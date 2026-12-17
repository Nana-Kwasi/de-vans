package com.quickchop.service.push;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.interfaces.ECPublicKey;
import java.security.spec.*;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;

/**
 * Sends a Web Push message to a browser subscription (rider portal, admin dashboard).
 *
 * Implements the two standards involved with the JDK alone, rather than pulling in a
 * library and its BouncyCastle / async-HTTP dependencies:
 *  - RFC 8291 message encryption ("aes128gcm"): the payload is encrypted to the
 *    browser's key, so the push service (Google, Apple, Mozilla) cannot read it.
 *  - RFC 8292 VAPID: a short-lived ES256 JWT proves the message comes from us.
 *
 * Works for Chrome/Edge/Firefox on any OS, and Safari on macOS and on iPhone (iOS 16.4+,
 * when the portal has been added to the Home Screen).
 */
public class WebPushSender {

    private static final Logger log = LoggerFactory.getLogger(WebPushSender.class);
    private static final Base64.Encoder B64URL = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64URL_DEC = Base64.getUrlDecoder();
    private static final SecureRandom RANDOM = new SecureRandom();

    /** Outcome of one send. GONE means the subscription is dead and should be deleted. */
    public enum Result { SENT, GONE, FAILED }

    private final ECParameterSpec p256;
    private final ECPrivateKey vapidPrivate;
    private final String vapidPublicB64;
    private final String subject;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    private record ECPrivateKey(PrivateKey key) {}

    /**
     * @param publicKeyB64  VAPID public key, base64url uncompressed point (65 bytes)
     * @param privateKeyB64 VAPID private key, base64url raw scalar (32 bytes)
     * @param subject       contact for push services, "mailto:..." or "https://..."
     */
    public WebPushSender(String publicKeyB64, String privateKeyB64, String subject) throws GeneralSecurityException {
        this.p256 = p256();
        KeyFactory kf = KeyFactory.getInstance("EC");
        this.vapidPrivate = new ECPrivateKey(kf.generatePrivate(
                new ECPrivateKeySpec(new BigInteger(1, B64URL_DEC.decode(privateKeyB64)), p256)));
        // Decoding validates the public key up front, so a typo fails at startup.
        decodePoint(B64URL_DEC.decode(publicKeyB64));
        this.vapidPublicB64 = publicKeyB64;
        this.subject = subject;
    }

    public String publicKey() { return vapidPublicB64; }

    public Result send(String endpoint, String p256dhB64, String authB64, String payloadJson, boolean urgent) {
        try {
            byte[] body = encrypt(payloadJson.getBytes(StandardCharsets.UTF_8),
                    B64URL_DEC.decode(stripPadding(p256dhB64)), B64URL_DEC.decode(stripPadding(authB64)));
            URI uri = URI.create(endpoint);
            String audience = uri.getScheme() + "://" + uri.getHost() + (uri.getPort() == -1 ? "" : ":" + uri.getPort());
            HttpRequest req = HttpRequest.newBuilder(uri)
                    .timeout(Duration.ofSeconds(15))
                    .header("Content-Type", "application/octet-stream")
                    .header("Content-Encoding", "aes128gcm")
                    .header("TTL", "86400")
                    .header("Urgency", urgent ? "high" : "normal")
                    .header("Authorization", "vapid t=" + vapidJwt(audience) + ", k=" + vapidPublicB64)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body))
                    .build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            int code = res.statusCode();
            if (code >= 200 && code < 300) return Result.SENT;
            // 404/410: unsubscribed or expired. 403 with a key mismatch also never recovers.
            if (code == 404 || code == 410) return Result.GONE;
            log.warn("[webpush] {} from {}: {}", code, uri.getHost(), truncate(res.body()));
            return Result.FAILED;
        } catch (IllegalArgumentException e) {
            // Malformed keys or endpoint: the subscription can never work.
            log.warn("[webpush] bad subscription: {}", e.getMessage());
            return Result.GONE;
        } catch (Exception e) {
            log.warn("[webpush] send failed: {}", e.toString());
            return Result.FAILED;
        }
    }

    // ------------------------------------------------------------ RFC 8291

    byte[] encrypt(byte[] plaintext, byte[] uaPublic, byte[] authSecret) throws GeneralSecurityException {
        KeyPairGenerator kpg = KeyPairGenerator.getInstance("EC");
        kpg.initialize(new ECGenParameterSpec("secp256r1"), RANDOM);
        KeyPair as = kpg.generateKeyPair();
        byte[] asPublic = encodePoint(((ECPublicKey) as.getPublic()).getW());

        KeyAgreement ka = KeyAgreement.getInstance("ECDH");
        ka.init(as.getPrivate());
        ka.doPhase(decodePoint(uaPublic), true);
        byte[] ecdhSecret = ka.generateSecret();

        byte[] salt = new byte[16];
        RANDOM.nextBytes(salt);

        // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0 || ua_public || as_public, 32)
        byte[] prkKey = hmac(authSecret, ecdhSecret);
        byte[] keyInfo = concat("WebPush: info\0".getBytes(StandardCharsets.US_ASCII), uaPublic, asPublic, new byte[]{1});
        byte[] ikm = hmac(prkKey, keyInfo);

        byte[] prk = hmac(salt, ikm);
        byte[] cek = slice(hmac(prk, concat("Content-Encoding: aes128gcm\0".getBytes(StandardCharsets.US_ASCII), new byte[]{1})), 16);
        byte[] nonce = slice(hmac(prk, concat("Content-Encoding: nonce\0".getBytes(StandardCharsets.US_ASCII), new byte[]{1})), 12);

        // Single record: content || 0x02 (last-record delimiter), no padding.
        Cipher gcm = Cipher.getInstance("AES/GCM/NoPadding");
        gcm.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
        byte[] ciphertext = gcm.doFinal(concat(plaintext, new byte[]{2}));

        // Header: salt(16) || record size(4) || key id length(1) || key id (as_public)
        return ByteBuffer.allocate(16 + 4 + 1 + asPublic.length + ciphertext.length)
                .put(salt).putInt(4096).put((byte) asPublic.length).put(asPublic).put(ciphertext)
                .array();
    }

    // ------------------------------------------------------------ RFC 8292

    private String vapidJwt(String audience) throws GeneralSecurityException {
        String header = B64URL.encodeToString("{\"typ\":\"JWT\",\"alg\":\"ES256\"}".getBytes(StandardCharsets.UTF_8));
        long exp = Instant.now().plus(Duration.ofHours(12)).getEpochSecond();
        String claims = "{\"aud\":\"" + audience + "\",\"exp\":" + exp + ",\"sub\":\"" + subject + "\"}";
        String signingInput = header + "." + B64URL.encodeToString(claims.getBytes(StandardCharsets.UTF_8));
        // P1363 gives the raw r||s (64 bytes) JWS wants, instead of DER.
        Signature sig = Signature.getInstance("SHA256withECDSAinP1363Format");
        sig.initSign(vapidPrivate.key());
        sig.update(signingInput.getBytes(StandardCharsets.US_ASCII));
        return signingInput + "." + B64URL.encodeToString(sig.sign());
    }

    // ------------------------------------------------------------ helpers

    /** Generates a fresh VAPID key pair: [publicB64, privateB64]. Used once, by hand. */
    public static String[] generateKeys() throws GeneralSecurityException {
        KeyPairGenerator kpg = KeyPairGenerator.getInstance("EC");
        kpg.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair kp = kpg.generateKeyPair();
        byte[] pub = encodePoint(((ECPublicKey) kp.getPublic()).getW());
        byte[] priv = toFixed(((java.security.interfaces.ECPrivateKey) kp.getPrivate()).getS().toByteArray(), 32);
        return new String[]{B64URL.encodeToString(pub), B64URL.encodeToString(priv)};
    }

    private PublicKey decodePoint(byte[] uncompressed) throws GeneralSecurityException {
        if (uncompressed.length != 65 || uncompressed[0] != 0x04) {
            throw new IllegalArgumentException("expected a 65-byte uncompressed P-256 point");
        }
        BigInteger x = new BigInteger(1, java.util.Arrays.copyOfRange(uncompressed, 1, 33));
        BigInteger y = new BigInteger(1, java.util.Arrays.copyOfRange(uncompressed, 33, 65));
        return KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(new ECPoint(x, y), p256));
    }

    private static byte[] encodePoint(ECPoint w) {
        return concat(new byte[]{4}, toFixed(w.getAffineX().toByteArray(), 32), toFixed(w.getAffineY().toByteArray(), 32));
    }

    private static ECParameterSpec p256() throws GeneralSecurityException {
        AlgorithmParameters params = AlgorithmParameters.getInstance("EC");
        params.init(new ECGenParameterSpec("secp256r1"));
        return params.getParameterSpec(ECParameterSpec.class);
    }

    /** Big-endian integer bytes to exactly `len` bytes (drops a sign byte, left-pads zeros). */
    private static byte[] toFixed(byte[] b, int len) {
        if (b.length == len) return b;
        byte[] out = new byte[len];
        if (b.length > len) System.arraycopy(b, b.length - len, out, 0, len);
        else System.arraycopy(b, 0, out, len - b.length, b.length);
        return out;
    }

    private static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }

    private static byte[] slice(byte[] b, int len) {
        return java.util.Arrays.copyOf(b, len);
    }

    private static byte[] concat(byte[]... parts) {
        int n = 0;
        for (byte[] p : parts) n += p.length;
        ByteBuffer buf = ByteBuffer.allocate(n);
        for (byte[] p : parts) buf.put(p);
        return buf.array();
    }

    /** Browsers send base64url without padding, but some libraries add it or use + and /. */
    private static String stripPadding(String s) {
        return s.replace('+', '-').replace('/', '_').replace("=", "");
    }

    private static String truncate(String s) {
        return s == null ? "" : s.length() > 200 ? s.substring(0, 200) + "…" : s;
    }
}
