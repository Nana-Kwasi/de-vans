import { useState } from "react";
import { AuthApi } from "@/api/endpoints";
import { rememberLoginPassword, takeLoginPassword, useAuth } from "@/store/auth";

/**
 * Blocks the dashboard while the signed-in admin is still on a default password (a new
 * account, or one another admin reset). It can't be dismissed: the only ways out are
 * choosing a new password or signing out.
 */
export function ForcePasswordChange() {
  const mustChange = useAuth((s) => s.mustChangePassword);
  const clearMustChange = useAuth((s) => s.clearMustChangePassword);
  const logout = useAuth((s) => s.logout);
  const fullName = useAuth((s) => s.fullName);

  // The default password was typed seconds ago at sign-in; reuse it when we still have it.
  const remembered = takeLoginPassword();
  const [current, setCurrent] = useState(remembered ?? "");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!mustChange) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next.length < 8) return setError("New password must be at least 8 characters.");
    if (next !== confirm) return setError("The two new passwords don't match.");
    if (next === current) return setError("Choose a password different from the default one.");
    setSaving(true);
    try {
      await AuthApi.changePassword(current, next);
      rememberLoginPassword(null);
      clearMustChange();
    } catch (err: any) {
      setError(err?.response?.data?.message ?? "Could not change password. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="card w-full max-w-md p-6 shadow-2xl sm:p-7">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-2xl">🔐</div>
        <h2 className="text-xl font-black text-ink">Set your own password</h2>
        <p className="mt-1 text-sm text-ink-muted">
          {fullName ? `Welcome, ${fullName.split(" ")[0]}. ` : ""}You signed in with a default password. Choose a new
          one to continue — the default stops working once you do.
        </p>

        {error && <div className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">{error}</div>}

        <div className="mt-5 space-y-3">
          {!remembered && (
            <div>
              <label className="label">Default password</label>
              <input type={show ? "text" : "password"} className="input" value={current} required
                     onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
            </div>
          )}
          <div>
            <label className="label">New password</label>
            <input type={show ? "text" : "password"} className="input" value={next} required autoFocus
                   onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
            <p className="mt-1 text-xs text-ink-muted">At least 8 characters.</p>
          </div>
          <div>
            <label className="label">Confirm new password</label>
            <input type={show ? "text" : "password"} className="input" value={confirm} required
                   onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
          </label>
        </div>

        <button type="submit" disabled={saving} className="btn-primary mt-5 w-full py-3 disabled:opacity-40">
          {saving ? "Saving…" : "Save new password"}
        </button>
        <button type="button" onClick={logout} className="mt-3 w-full text-center text-sm font-semibold text-ink-muted hover:text-ink">
          Sign out
        </button>
      </form>
    </div>
  );
}
