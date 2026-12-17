package com.quickchop.service.push;

/** Prints a new VAPID key pair for VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY. Run once. */
public final class VapidKeys {
    public static void main(String[] args) throws Exception {
        String[] k = WebPushSender.generateKeys();
        System.out.println("VAPID_PUBLIC_KEY=" + k[0]);
        System.out.println("VAPID_PRIVATE_KEY=" + k[1]);
    }
}
