import { useState, type FormEvent } from 'react';

/**
 * Real email/password sign-in against Supabase Auth (the Lab's dev project), used only when
 * VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are configured (SupabaseLabApi path).
 * On success the access token is kept in sessionStorage only (never in the URL) and the page
 * reloads so LabContext picks it up. No password is ever logged or sent anywhere but Supabase.
 */
export function SignIn({ url, anonKey, onSignedIn }: { url: string; anonKey: string; onSignedIn: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string; msg?: string };
      if (!res.ok || !data.access_token) {
        setError(data.error_description || data.msg || 'Could not sign in. Check your email and password.');
        setBusy(false);
        return;
      }
      sessionStorage.setItem('jovlis.access_token', data.access_token);
      onSignedIn();
    } catch {
      setError('You appear to be offline. Try again when you are back online.');
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#081426] px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#111B2B] p-8 shadow-2xl">
        <h1 className="text-xl font-semibold text-white mb-1">JOVLIS Simulation Lab</h1>
        <p className="text-sm text-slate-400 mb-6">Sign in with your JOVLIS account.</p>
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </div>
        )}
        <label htmlFor="lab-email" className="block text-xs font-medium text-slate-400 mb-1">Email</label>
        <input
          id="lab-email"
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-4 w-full rounded-lg border border-white/10 bg-[#182536] px-3 py-2 text-sm text-white outline-none focus:border-[#0054C7]"
        />
        <label htmlFor="lab-password" className="block text-xs font-medium text-slate-400 mb-1">Password</label>
        <input
          id="lab-password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mb-6 w-full rounded-lg border border-white/10 bg-[#182536] px-3 py-2 text-sm text-white outline-none focus:border-[#0054C7]"
        />
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-[#0054C7] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0054C7]/90 disabled:opacity-60"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="mt-4 text-xs text-slate-500">This is a development sign-in for JOVLIS staff and testers.</p>
      </form>
    </div>
  );
}
