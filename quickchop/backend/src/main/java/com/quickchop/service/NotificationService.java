package com.quickchop.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.AndroidConfig;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingException;
import com.google.firebase.messaging.Message;
import com.google.firebase.messaging.MessagingErrorCode;
import com.quickchop.entity.Order;
import com.quickchop.entity.PushDevice;
import com.quickchop.entity.PushDevice.Kind;
import com.quickchop.entity.PushDevice.OwnerType;
import com.quickchop.repository.PushDeviceRepository;
import com.quickchop.service.push.PushMessage;
import com.quickchop.service.push.WebPushSender;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Push notifications for everyone: customers (mobile app), riders and admins (browser).
 *
 * Each registered device is reached over the channel that suits it:
 *  - Android app  → Firebase Cloud Messaging, directly, with our own service account
 *  - iPhone app   → Expo's push service, which forwards to Apple (APNs)
 *  - browsers     → Web Push (VAPID), for the rider portal and the admin dashboard
 *
 * Sends happen after the surrounding transaction commits (so a notification never
 * announces something that was rolled back, and the app's refetch finds the new state)
 * and off the request thread (so a slow push service never slows an order down).
 * Devices the push services report as gone are deleted.
 *
 * Every channel degrades to logging when unconfigured, so local dev needs no keys.
 */
@Service
public class NotificationService {

    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);
    private static final String EXPO_URL = "https://exp.host/--/api/v2/push/send";
    /** Android notification channel the app creates; high importance = heads-up banner. */
    public static final String ANDROID_CHANNEL = "orders";

    private final PushDeviceRepository devices;
    private final Executor executor;
    private final ObjectMapper json = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    private final String fcmJson;
    private final String fcmPath;
    private final String expoAccessToken;
    private final String vapidPublic;
    private final String vapidPrivate;
    private final String vapidSubject;

    private FirebaseMessaging fcm;      // null when Android push is unconfigured
    private WebPushSender webPush;      // null when browser push is unconfigured

    public NotificationService(PushDeviceRepository devices,
                               @Qualifier("pushExecutor") Executor executor,
                               @Value("${fcm.credentials-json:}") String fcmJson,
                               @Value("${fcm.credentials-path:}") String fcmPath,
                               @Value("${push.expo-access-token:}") String expoAccessToken,
                               @Value("${push.vapid-public-key:}") String vapidPublic,
                               @Value("${push.vapid-private-key:}") String vapidPrivate,
                               @Value("${push.vapid-subject:mailto:admin@qookaqooks.com}") String vapidSubject) {
        this.devices = devices;
        this.executor = executor;
        this.fcmJson = fcmJson;
        this.fcmPath = fcmPath;
        this.expoAccessToken = expoAccessToken;
        this.vapidPublic = vapidPublic;
        this.vapidPrivate = vapidPrivate;
        this.vapidSubject = vapidSubject;
    }

    @PostConstruct
    void init() {
        initFcm();
        if (!isBlank(vapidPublic) && !isBlank(vapidPrivate)) {
            try {
                webPush = new WebPushSender(vapidPublic.trim(), vapidPrivate.trim(), vapidSubject);
                log.info("Web Push enabled (rider portal + admin dashboard).");
            } catch (Exception e) {
                log.error("Invalid VAPID keys — browser push disabled.", e);
            }
        } else {
            log.info("Web Push disabled (no VAPID keys) — rider/admin pushes will be logged only.");
        }
        log.info("iPhone push via Expo: always on{}", isBlank(expoAccessToken) ? "" : " (access token set)");
    }

    private void initFcm() {
        if (isBlank(fcmJson) && isBlank(fcmPath)) {
            log.info("FCM disabled (no credentials) — Android pushes will be logged only.");
            return;
        }
        try (InputStream in = !isBlank(fcmJson)
                ? new ByteArrayInputStream(fcmJson.getBytes(StandardCharsets.UTF_8))
                : new FileInputStream(fcmPath)) {
            FirebaseOptions options = FirebaseOptions.builder()
                    .setCredentials(GoogleCredentials.fromStream(in))
                    .build();
            FirebaseApp app = FirebaseApp.getApps().isEmpty()
                    ? FirebaseApp.initializeApp(options)
                    : FirebaseApp.getInstance();
            fcm = FirebaseMessaging.getInstance(app);
            log.info("FCM enabled (Android push), project {}", options.getProjectId());
        } catch (Exception e) {
            // Never fail startup because of push config — degrade to logging.
            log.error("Failed to initialise FCM — Android pushes will be logged only.", e);
        }
    }

    // ================================================================ registration

    public String vapidPublicKey() {
        return webPush == null ? null : webPush.publicKey();
    }

    /** Registers (or moves) a phone's token to this customer. */
    @Transactional
    public void registerApp(OwnerType owner, UUID ownerId, String token, String platform) {
        String t = token.trim();
        Kind kind = t.startsWith("ExponentPushToken[") || t.startsWith("ExpoPushToken[") ? Kind.EXPO : Kind.FCM;
        PushDevice d = devices.findByToken(t).orElseGet(PushDevice::new);
        d.setOwnerType(owner);
        d.setOwnerId(ownerId);
        d.setKind(kind);
        d.setToken(t);
        d.setPlatform(platform == null ? (kind == Kind.EXPO ? "ios" : "android") : platform);
        d.setLastSeenAt(OffsetDateTime.now());
        devices.save(d);
    }

    /** Registers (or moves) a browser's Web Push subscription. */
    @Transactional
    public void registerWeb(OwnerType owner, UUID ownerId, String endpoint, String p256dh, String auth) {
        PushDevice d = devices.findByToken(endpoint).orElseGet(PushDevice::new);
        d.setOwnerType(owner);
        d.setOwnerId(ownerId);
        d.setKind(Kind.WEBPUSH);
        d.setToken(endpoint);
        d.setP256dh(p256dh);
        d.setAuthSecret(auth);
        d.setPlatform("web");
        d.setLastSeenAt(OffsetDateTime.now());
        devices.save(d);
    }

    /** Signing out on one device: it stops receiving that person's notifications. */
    public void unregister(OwnerType owner, UUID ownerId, String token) {
        devices.deleteOwned(token.trim(), owner, ownerId);
    }

    /** Signing out everywhere / deactivation: every device of that person. */
    public void unregisterAll(OwnerType owner, UUID ownerId) {
        devices.deleteAllOwned(owner, ownerId);
    }

    public long reachableCustomers() {
        return devices.countOwners(OwnerType.CUSTOMER);
    }

    // ================================================================ customers

    /** The status-change notification for an order (same wording as the email). */
    public void sendOrderUpdate(Order order) {
        sendOrderUpdate(order, null);
    }

    /** Status change plus an extra line in the notification (e.g. the delivery code). */
    public void sendOrderUpdate(Order order, String extraLine) {
        String body = statusMessage(order) + (isBlank(extraLine) ? "" : " " + extraLine);
        toCustomer(order.getCustomerId(), orderMessage(order, body, "order_status"));
    }

    /** An order message that is not a status change (e.g. "your rider has arrived"). */
    public void sendOrderMessage(Order order, String body) {
        toCustomer(order.getCustomerId(), orderMessage(order, body, "order_message"));
    }

    private PushMessage orderMessage(Order order, String body, String type) {
        return PushMessage.of("Order " + order.getOrderNumber(), body)
                .data("type", type)
                .data("orderId", order.getId())
                .data("orderNumber", order.getOrderNumber())
                .data("status", order.getStatus().name())
                .tag("order-" + order.getId())
                .build();
    }

    public void toCustomer(UUID customerId, PushMessage msg) {
        send(devices.findByOwnerTypeAndOwnerId(OwnerType.CUSTOMER, customerId), msg, "customer " + customerId);
    }

    /** Admin broadcast to every customer. Runs now (the admin waits for the count). */
    public int broadcastToCustomers(String title, String body) {
        PushMessage msg = PushMessage.of(title, body).data("type", "broadcast").normalPriority().build();
        List<PushDevice> all = devices.findByOwnerType(OwnerType.CUSTOMER);
        int ok = deliver(all, msg);
        log.info("[push] broadcast '{}' accepted for {}/{} devices", title, ok, all.size());
        return ok;
    }

    // ================================================================ riders & admins

    public void toRider(UUID riderId, PushMessage msg) {
        send(devices.findByOwnerTypeAndOwnerId(OwnerType.RIDER, riderId), msg, "rider " + riderId);
    }

    public void toRiders(Collection<UUID> riderIds, PushMessage msg) {
        if (riderIds.isEmpty()) return;
        send(devices.findByOwnerTypeAndOwnerIdIn(OwnerType.RIDER, riderIds), msg, riderIds.size() + " riders");
    }

    public void toAdmins(PushMessage msg) {
        send(devices.findByOwnerType(OwnerType.ADMIN), msg, "admins");
    }

    // ================================================================ delivery

    private void send(List<PushDevice> targets, PushMessage msg, String who) {
        if (targets.isEmpty()) {
            log.info("[push] no devices for {} — '{}: {}'", who, msg.title(), msg.body());
            return;
        }
        // Copy what the sender needs: entities must not cross into the worker thread.
        List<PushDevice> snapshot = List.copyOf(targets);
        Runnable job = () -> {
            int ok = deliver(snapshot, msg);
            log.info("[push] '{}' → {}: {}/{} devices", msg.title(), who, ok, snapshot.size());
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    executor.execute(job);
                }
            });
        } else {
            executor.execute(job);
        }
    }

    /** Sends to every device; returns how many the push services accepted. */
    private int deliver(List<PushDevice> targets, PushMessage msg) {
        AtomicInteger ok = new AtomicInteger();
        List<PushDevice> expo = new ArrayList<>();
        for (PushDevice d : targets) {
            switch (d.getKind()) {
                case FCM -> { if (sendFcm(d, msg)) ok.incrementAndGet(); }
                case WEBPUSH -> { if (sendWeb(d, msg)) ok.incrementAndGet(); }
                case EXPO -> expo.add(d);
            }
        }
        ok.addAndGet(sendExpo(expo, msg));
        return ok.get();
    }

    /**
     * Android. A data-only, high-priority message in the shape expo-notifications reads
     * (title / message / body-as-JSON / channelId): the app's own messaging service then
     * shows it in every state — killed, background or open — with our channel, and a tap
     * reaches the app's response listener with the data intact.
     */
    private boolean sendFcm(PushDevice d, PushMessage msg) {
        if (fcm == null) {
            log.info("[push:fcm-off] {} → {}: {}", mask(d.getToken()), msg.title(), msg.body());
            return false;
        }
        try {
            Message m = Message.builder()
                    .setToken(d.getToken())
                    .putData("title", msg.title())
                    .putData("message", msg.body())
                    .putData("body", json.writeValueAsString(msg.data()))
                    .putData("channelId", ANDROID_CHANNEL)
                    .putData("color", "#FF7A18")
                    .putData("tag", msg.tag() == null ? UUID.randomUUID().toString() : msg.tag())
                    .setAndroidConfig(AndroidConfig.builder()
                            .setPriority(msg.urgent() ? AndroidConfig.Priority.HIGH : AndroidConfig.Priority.NORMAL)
                            .setTtl(Duration.ofDays(1).toMillis())
                            .build())
                    .build();
            fcm.send(m);
            return true;
        } catch (FirebaseMessagingException e) {
            MessagingErrorCode code = e.getMessagingErrorCode();
            if (code == MessagingErrorCode.UNREGISTERED || code == MessagingErrorCode.SENDER_ID_MISMATCH
                    || (code == MessagingErrorCode.INVALID_ARGUMENT && String.valueOf(e.getMessage()).contains("registration token"))) {
                forget(d, code.name());
            } else {
                log.warn("[push:fcm] {} failed: {} {}", mask(d.getToken()), code, e.getMessage());
            }
            return false;
        } catch (Exception e) {
            log.warn("[push:fcm] {} failed: {}", mask(d.getToken()), e.toString());
            return false;
        }
    }

    /** iPhone, via Expo → APNs. Batched (Expo takes up to 100 per request). */
    private int sendExpo(List<PushDevice> targets, PushMessage msg) {
        int ok = 0;
        for (int i = 0; i < targets.size(); i += 100) {
            List<PushDevice> batch = targets.subList(i, Math.min(i + 100, targets.size()));
            try {
                List<Map<String, Object>> payload = new ArrayList<>();
                for (PushDevice d : batch) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("to", d.getToken());
                    m.put("title", msg.title());
                    m.put("body", msg.body());
                    m.put("data", msg.data());
                    m.put("sound", "default");
                    m.put("priority", msg.urgent() ? "high" : "normal");
                    m.put("channelId", ANDROID_CHANNEL);
                    m.put("ttl", 86400);
                    payload.add(m);
                }
                HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(EXPO_URL))
                        .timeout(Duration.ofSeconds(20))
                        .header("Content-Type", "application/json")
                        .header("Accept", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload)));
                if (!isBlank(expoAccessToken)) req.header("Authorization", "Bearer " + expoAccessToken);
                HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() != 200) {
                    log.warn("[push:expo] HTTP {}: {}", res.statusCode(), res.body());
                    continue;
                }
                JsonNode tickets = json.readTree(res.body()).path("data");
                for (int j = 0; j < batch.size() && j < tickets.size(); j++) {
                    JsonNode t = tickets.get(j);
                    if ("ok".equals(t.path("status").asText())) {
                        ok++;
                    } else {
                        String err = t.path("details").path("error").asText("");
                        if ("DeviceNotRegistered".equals(err)) forget(batch.get(j), err);
                        else log.warn("[push:expo] {} rejected: {} {}", mask(batch.get(j).getToken()), err, t.path("message").asText());
                    }
                }
            } catch (Exception e) {
                log.warn("[push:expo] batch failed: {}", e.toString());
            }
        }
        return ok;
    }

    /** Browser (rider portal / admin dashboard). The service worker reads this JSON. */
    private boolean sendWeb(PushDevice d, PushMessage msg) {
        if (webPush == null) {
            log.info("[push:web-off] {}: {}", msg.title(), msg.body());
            return false;
        }
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("title", msg.title());
            payload.put("body", msg.body());
            payload.put("url", msg.url() == null ? "/" : msg.url());
            payload.put("tag", msg.tag());
            payload.put("urgent", msg.urgent());
            payload.put("data", msg.data());
            WebPushSender.Result r = webPush.send(d.getToken(), d.getP256dh(), d.getAuthSecret(),
                    json.writeValueAsString(payload), msg.urgent());
            if (r == WebPushSender.Result.GONE) forget(d, "subscription expired");
            return r == WebPushSender.Result.SENT;
        } catch (Exception e) {
            log.warn("[push:web] failed: {}", e.toString());
            return false;
        }
    }

    private void forget(PushDevice d, String why) {
        log.info("[push] removing dead {} device {} ({})", d.getKind(), mask(d.getToken()), why);
        try {
            devices.deleteByTokenValue(d.getToken());
        } catch (Exception e) {
            log.warn("[push] could not remove device: {}", e.toString());
        }
    }

    // ================================================================ wording

    /** Customer-facing sentence for a status. OrderService uses the same wording for email. */
    public static String statusMessage(Order order) {
        return switch (order.getStatus()) {
            case ORDER_RECEIVED -> "We've received your order!";
            case PREPARING -> order.isPickup() ? "Your order is being processed." : "Your food is being prepared.";
            case AWAITING_RIDER -> "Your food is ready — we're assigning a rider.";
            case RIDER_ASSIGNED -> "A rider has accepted your order and is heading to the kitchen.";
            case OUT_FOR_DELIVERY -> "Your order is out for delivery.";
            case DELIVERED -> "Your order has been delivered. Enjoy!";
            case READY -> "Your order is ready for pickup!";
            case CANCELLED -> "Your order was cancelled.";
        };
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String mask(String token) {
        if (token == null || token.length() < 12) return "<none>";
        return token.substring(0, 12) + "…";
    }
}
