import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BroadcastApi } from "@/api/endpoints";

/** Send one message to every customer — push notification now, SMS once a provider is set up. */
export function MessagesPage() {
  const qc = useQueryClient();
  const { data: audience } = useQuery({ queryKey: ["broadcastAudience"], queryFn: BroadcastApi.audience });
  const { data: history, isLoading } = useQuery({ queryKey: ["broadcasts"], queryFn: BroadcastApi.list });
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [push, setPush] = useState(true);
  const [sms, setSms] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const send = useMutation({
    mutationFn: () => BroadcastApi.send({ title: title.trim(), message: message.trim(), push, sms }),
    onSuccess: () => {
      setTitle("");
      setMessage("");
      setConfirming(false);
      qc.invalidateQueries({ queryKey: ["broadcasts"] });
    },
  });

  const canSend = title.trim() && message.trim() && (push || sms) && !send.isPending;
  const smsReady = audience?.smsConfigured ?? false;

  return (
    <div className="max-w-2xl">
      <h1 className="mb-1 text-2xl font-black text-ink">Messages</h1>
      <p className="mb-5 text-sm text-ink-muted">Send a general message to all your customers — new dishes, promos, closures.</p>

      <form
        className="card p-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) setConfirming(true);
        }}
      >
        <div className="mb-3">
          <label className="label">Title</label>
          <input className="input" maxLength={120} placeholder="Weekend special 🍗" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="mb-1">
          <label className="label">Message</label>
          <textarea
            className="input min-h-[110px]"
            maxLength={1000}
            placeholder="Get 10% off all chicken meals this Saturday only!"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>
        <p className="mb-4 text-right text-xs text-ink-muted">
          {message.length}/1000{sms && message.length + title.length > 158 ? " · long SMS (sent as multiple parts)" : ""}
        </p>

        <p className="label">Send via</p>
        <div className="mb-2 flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} />
            App notification
            <span className="font-normal text-ink-muted">({audience?.withPush ?? "…"} customers with the app's notifications on)</span>
          </label>
          <label className={`flex items-center gap-2 text-sm font-semibold ${smsReady ? "text-ink" : "text-ink-muted"}`}>
            <input type="checkbox" checked={sms} disabled={!smsReady} onChange={(e) => setSms(e.target.checked)} />
            SMS
            <span className="font-normal text-ink-muted">
              {smsReady ? `(${audience?.withPhone ?? "…"} customers with a phone number)` : "(not set up yet — SMS provider coming soon)"}
            </span>
          </label>
        </div>
        <p className="mb-4 text-xs text-ink-muted">{audience ? `${audience.customers} customers in total.` : ""}</p>

        {confirming ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
            <p className="mb-3 text-sm font-semibold text-ink">
              Send “{title.trim()}” to all customers now? This can't be undone.
            </p>
            <div className="flex gap-2">
              <button type="button" className="btn-primary px-5 py-2" disabled={send.isPending} onClick={() => send.mutate()}>
                {send.isPending ? "Sending…" : "Yes, send"}
              </button>
              <button type="button" className="btn-ghost px-5 py-2" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="submit" disabled={!canSend} className="btn-primary px-6 py-2.5 disabled:opacity-40">
            Send to all customers
          </button>
        )}
        {send.isError && <p className="mt-3 text-sm font-semibold text-red-600">Could not send. Try again.</p>}
        {send.isSuccess && (
          <p className="mt-3 text-sm font-semibold text-emerald-600">
            Sent ✓ — {send.data.pushRecipients} app notifications{send.data.channels.includes("SMS") ? `, ${send.data.smsRecipients} SMS` : ""}.
          </p>
        )}
      </form>

      <h2 className="mb-3 mt-8 text-lg font-black text-ink">Sent messages</h2>
      {isLoading ? (
        <div className="card p-6 font-semibold text-ink-muted">Loading…</div>
      ) : !history?.length ? (
        <div className="card p-6 text-center font-semibold text-ink-muted">No messages sent yet.</div>
      ) : (
        <div className="flex flex-col gap-3">
          {history.map((b) => (
            <div key={b.id} className="card p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="font-black text-ink">{b.title}</p>
                <span className="whitespace-nowrap text-xs text-ink-muted">{new Date(b.createdAt).toLocaleString()}</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{b.message}</p>
              <p className="mt-2 text-xs text-ink-muted">
                {b.channels.split(",").map((c) => (c === "PUSH" ? `📱 ${b.pushRecipients} notified` : `💬 ${b.smsRecipients} SMS`)).join(" · ")}
                {b.sentBy ? ` · by ${b.sentBy}` : ""}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
