import axios, { AxiosInstance } from "axios";
import { config } from "@/api/config";

/**
 * Browser push notifications for the rider portal and the admin dashboard.
 *
 * The browser subscribes with our public VAPID key; the backend stores the subscription
 * against the signed-in rider or admin and sends to it (see NotificationService). The
 * service worker (public/sw.js) shows each message and opens the right page on click —
 * even when no tab is open.
 *
 * iPhone/iPad: Safari only allows web push for a site added to the Home Screen
 * (iOS 16.4+), so the banner explains that step there instead of offering a button.
 */

export type PushRole = "rider" | "admin";
export type PushState = "unsupported" | "needs-install" | "default" | "denied" | "granted" | "unavailable";

const SUBSCRIBE_PATH: Record<PushRole, string> = {
  rider: "/api/rider/push-subscription",
  admin: "/api/admin/push-subscription",
};

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export function pushState(): PushState {
  if (!supported()) return isIos() && !isStandalone() ? "needs-install" : "unsupported";
  return Notification.permission as PushState;
}

let keyPromise: Promise<string | null> | null = null;
function publicKey(): Promise<string | null> {
  keyPromise ??= axios
    .get<{ publicKey: string | null }>(`${config.apiBaseUrl}/api/push/web-key`, { timeout: 10000 })
    .then((r) => r.data.publicKey)
    .catch(() => {
      keyPromise = null; // retry next time
      return null;
    });
  return keyPromise;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const sameKey = (a: ArrayBuffer | null, b: Uint8Array) => {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
};

async function registration() {
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return navigator.serviceWorker.ready;
}

/** Subscribes this browser and registers it with the backend. */
async function subscribeAndSave(role: PushRole, http: AxiosInstance): Promise<PushState> {
  const key = await publicKey();
  if (!key) return "unavailable";
  const reg = await registration();
  const appKey = keyBytes(key);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an old key can no longer be sent to.
  if (sub && !sameKey(sub.options.applicationServerKey, appKey)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  const json = sub.toJSON();
  await http.post(SUBSCRIBE_PATH[role], {
    endpoint: json.endpoint,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
  });
  return "granted";
}

/** From a button press: asks permission (browsers require a user gesture), then subscribes. */
export async function enablePush(role: PushRole, http: AxiosInstance): Promise<PushState> {
  const state = pushState();
  if (state === "unsupported" || state === "needs-install") return state;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission as PushState;
  return subscribeAndSave(role, http);
}

/**
 * On every load while signed in: if permission is already granted, quietly make sure
 * the backend has this browser's current subscription (they rotate, and a sign-in on a
 * new account must move it over). Never prompts.
 */
export async function syncPush(role: PushRole, http: AxiosInstance): Promise<void> {
  if (pushState() !== "granted") return;
  try {
    await subscribeAndSave(role, http);
  } catch (e) {
    console.warn("[push] sync failed", e);
  }
}

/** Sign-out: this browser stops receiving the account's alerts. Best-effort. */
export async function disablePush(role: PushRole, http: AxiosInstance): Promise<void> {
  if (!supported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    const json = sub.toJSON();
    await http
      .delete(SUBSCRIBE_PATH[role], { data: { endpoint: json.endpoint, p256dh: json.keys?.p256dh, auth: json.keys?.auth } })
      .catch(() => {});
    await sub.unsubscribe();
  } catch {
    /* signed out regardless */
  }
}
