import { useEffect, useState } from "react";
import { AxiosInstance } from "axios";
import { enablePush, pushState, PushRole, PushState, syncPush } from "@/lib/webPush";

const COPY: Record<PushRole, { why: string; install: string }> = {
  rider: {
    why: "Get new delivery requests and assignments as notifications, even when this page is closed.",
    install: "To get delivery alerts on iPhone: tap Share, then “Add to Home Screen”, and open Qooka Rider from your home screen.",
  },
  admin: {
    why: "Get new paid orders, support requests and delivery problems as notifications, even when this tab is closed.",
    install: "To get alerts on iPhone or iPad: tap Share, then “Add to Home Screen”, and open the dashboard from there.",
  },
};

/**
 * Asks the signed-in rider or admin to turn on notifications, and keeps an already
 * granted browser registered. Shows nothing once notifications are on.
 */
export function PushBanner({ role, http, compact = false }: { role: PushRole; http: AxiosInstance; compact?: boolean }) {
  const [state, setState] = useState<PushState>(() => pushState());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(`push-banner-${role}`) === "x");

  useEffect(() => {
    syncPush(role, http);
  }, [role, http]);

  if (state === "granted" || state === "unsupported" || state === "unavailable" || dismissed) return null;

  const turnOn = async () => {
    setBusy(true);
    setError(null);
    try {
      setState(await enablePush(role, http));
    } catch (e) {
      setError("Couldn't turn on notifications. Try again, or check this site's notification setting.");
      console.warn("[push] enable failed", e);
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    sessionStorage.setItem(`push-banner-${role}`, "x");
    setDismissed(true);
  };

  return (
    <div className={`flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 ${compact ? "text-xs" : "text-sm"}`}>
      <span className="text-lg leading-none">🔔</span>
      <div className="min-w-0 flex-1">
        {state === "needs-install" && <p className="font-semibold">{COPY[role].install}</p>}
        {state === "denied" && (
          <p className="font-semibold">
            Notifications are blocked for this site. Allow them in your browser's site settings (the icon left of the address bar), then reload.
          </p>
        )}
        {state === "default" && (
          <>
            <p className="font-semibold">{COPY[role].why}</p>
            <button
              onClick={turnOn}
              disabled={busy}
              className="mt-2 rounded-full bg-brand px-4 py-1.5 text-xs font-black text-white disabled:opacity-60"
            >
              {busy ? "Turning on…" : "Turn on notifications"}
            </button>
          </>
        )}
        {error && <p className="mt-1 font-semibold text-red-700">{error}</p>}
      </div>
      <button onClick={dismiss} aria-label="Dismiss" className="px-1 text-base font-black text-amber-700">
        ×
      </button>
    </div>
  );
}
