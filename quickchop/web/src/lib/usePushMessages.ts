import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Messages from the service worker (public/sw.js):
 *  - "push": a notification just arrived — refetch, so the open page matches it now
 *    rather than at the next poll;
 *  - "open": the notification was clicked while this tab was open — route in place.
 */
export function usePushMessages() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const msg = e.data;
      if (msg?.type === "push") qc.invalidateQueries();
      if (msg?.type === "open" && typeof msg.url === "string") navigate(msg.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [navigate, qc]);
}

/**
 * The rider portal and the dashboard share one site but install as different home-screen
 * apps: point the manifest at the right one before "Add to Home Screen" reads it.
 */
export function useManifestForPath(pathname: string) {
  useEffect(() => {
    const href = pathname.startsWith("/rider") ? "/manifest-rider.webmanifest" : "/manifest-admin.webmanifest";
    let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "manifest";
      document.head.appendChild(link);
    }
    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
  }, [pathname]);
}
