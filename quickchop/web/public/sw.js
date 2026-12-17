/*
 * Service worker for push notifications (rider portal + admin dashboard).
 *
 * The backend encrypts each message to this browser's subscription; the browser hands
 * it here decrypted. We always show it, whether or not a tab is open or focused, so a
 * rider looking at the map still sees "New delivery request". Clicking opens (or
 * focuses) the page the message points at.
 *
 * Payload: { title, body, url, tag, urgent, data }
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { title: "Qooka Qooks", body: event.data ? event.data.text() : "" };
  }
  const title = msg.title || "Qooka Qooks";
  const options = {
    body: msg.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: msg.tag || undefined,
    // A replaced notification (same tag) should still buzz: it is new information.
    renotify: !!msg.tag,
    requireInteraction: !!msg.urgent,
    vibrate: msg.urgent ? [200, 100, 200, 100, 200] : [150],
    timestamp: Date.now(),
    data: { url: msg.url || "/", ...(msg.data || {}) },
  };
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      // Open tabs refresh right away instead of waiting for their next poll.
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((tabs) => tabs.forEach((t) => t.postMessage({ type: "push", payload: msg }))),
    ])
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Prefer a tab already in the same part of the site (rider portal vs dashboard).
      const area = target.pathname.startsWith("/rider") ? "/rider" : "/";
      const tab =
        tabs.find((t) => new URL(t.url).pathname.startsWith(area) && (area !== "/" || !new URL(t.url).pathname.startsWith("/rider"))) ||
        null;
      if (tab) {
        // The app routes in place (no reload) — see usePushMessages.
        await tab.focus();
        tab.postMessage({ type: "open", url: target.pathname + target.search });
        return;
      }
      await self.clients.openWindow(target.href);
    })()
  );
});
