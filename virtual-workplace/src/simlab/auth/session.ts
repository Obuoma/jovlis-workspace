/**
 * Supabase Auth session handling for the Simulation Lab sign-in (REST, no SDK).
 *
 * - Same Supabase project and endpoints as the original SignIn.tsx; only the publishable key is used.
 * - "Remember me" keeps the session in localStorage; otherwise sessionStorage (ends with the tab).
 * - The current access token is always mirrored to sessionStorage['jovlis.access_token'],
 *   which is what LabContext / SupabaseLabApi already read, so the Lab itself is unchanged.
 * - Tokens are refreshed shortly before they expire; if a refresh fails the user sees
 *   "Session expired" rather than a broken Lab.
 * - Passwords are only ever sent to Supabase and are never stored or logged.
 */

export interface AuthConfig { url: string; key: string }
export interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch seconds
  email: string;
  remember: boolean;
}

const KEY = 'jovlis.lab.session';
export const TOKEN_KEY = 'jovlis.access_token';
const FLAG = 'jovlis.lab.notice';
const RETURN = 'jovlis.lab.return';

let cfg: AuthConfig | null = null;
export function configure(c: AuthConfig) { cfg = c; }
function need(): AuthConfig { if (!cfg) throw new Error('auth not configured'); return cfg; }

function safe<T>(fn: () => T, fallback: T): T { try { return fn(); } catch { return fallback; } }

export function load(): Session | null {
  const raw = safe(() => sessionStorage.getItem(KEY), null) ?? safe(() => localStorage.getItem(KEY), null);
  if (!raw) return null;
  try { const s = JSON.parse(raw) as Session; return s.access_token && s.refresh_token ? s : null; } catch { return null; }
}

export function save(s: Session) {
  const keep = s.remember ? localStorage : sessionStorage;
  const drop = s.remember ? sessionStorage : localStorage;
  safe(() => { drop.removeItem(KEY); keep.setItem(KEY, JSON.stringify(s)); sessionStorage.setItem(TOKEN_KEY, s.access_token); }, undefined);
}

export function clear() {
  safe(() => { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); sessionStorage.removeItem(TOKEN_KEY); }, undefined);
}

/** One-shot notice shown on the next sign-in screen ("expired" | "signed-out" | "password-set"). */
export function setNotice(n: 'expired' | 'signed-out' | 'password-set') { safe(() => sessionStorage.setItem(FLAG, n), undefined); }
export function takeNotice(): string | null {
  return safe(() => { const n = sessionStorage.getItem(FLAG); sessionStorage.removeItem(FLAG); return n; }, null);
}

/** Remember the Lab page someone was trying to open, so sign-in can return them there. */
export function rememberReturn(hash: string) {
  if (hash && hash !== '#' && hash !== '#/' && !hash.includes('access_token')) safe(() => sessionStorage.setItem(RETURN, hash), undefined);
}
export function takeReturn(): string | null {
  return safe(() => { const r = sessionStorage.getItem(RETURN); sessionStorage.removeItem(RETURN); return r; }, null);
}

export const isExpired = (s: Session, skew = 30) => s.expires_at - skew <= Date.now() / 1000;

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; expires_at?: number; user?: { email?: string } };
type ErrorBody = { error?: string; error_code?: string; error_description?: string; msg?: string; message?: string };

function toSession(d: TokenResponse, remember: boolean, fallbackEmail = ''): Session {
  return {
    access_token: d.access_token!,
    refresh_token: d.refresh_token!,
    expires_at: d.expires_at ?? Math.floor(Date.now() / 1000) + (d.expires_in ?? 3600),
    email: d.user?.email ?? fallbackEmail,
    remember,
  };
}

async function post(path: string, body: unknown, token?: string, method = 'POST') {
  const c = need();
  const res = await fetch(`${c.url}/auth/v1/${path}`, {
    method,
    headers: { apikey: c.key, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as TokenResponse & ErrorBody;
  return { res, data };
}

export type AuthFail = { ok: false; kind: 'invalid' | 'unconfirmed' | 'rate' | 'network' | 'weak' | 'other'; message: string };
const NETWORK: AuthFail = { ok: false, kind: 'network', message: 'We could not reach JOVLIS. Check your connection and try again.' };

function fail(status: number, d: ErrorBody): AuthFail {
  const code = d.error_code || d.error || '';
  if (status === 429 || code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit')
    return { ok: false, kind: 'rate', message: 'Too many attempts. Wait a minute, then try again.' };
  if (code === 'email_not_confirmed')
    return { ok: false, kind: 'unconfirmed', message: 'This account has not been activated yet. Use the activation link in your JOVLIS welcome email.' };
  if (code === 'invalid_credentials' || code === 'invalid_grant' || status === 400)
    return { ok: false, kind: 'invalid', message: 'That email and password don’t match an authorised JOVLIS account. Check them and try again.' };
  if (code === 'weak_password' || code === 'same_password')
    return { ok: false, kind: 'weak', message: d.msg || d.message || 'Choose a stronger password.' };
  return { ok: false, kind: 'other', message: 'Something went wrong on our side. Try again in a moment.' };
}

export async function signIn(email: string, password: string, remember: boolean): Promise<{ ok: true; session: Session } | AuthFail> {
  try {
    const { res, data } = await post('token?grant_type=password', { email: email.trim(), password });
    if (!res.ok || !data.access_token) return fail(res.status, data);
    const s = toSession(data, remember, email.trim());
    save(s);
    return { ok: true, session: s };
  } catch { return NETWORK; }
}

export async function refresh(s: Session): Promise<Session | null> {
  try {
    const { res, data } = await post('token?grant_type=refresh_token', { refresh_token: s.refresh_token });
    if (!res.ok || !data.access_token) return null;
    const n = toSession(data, s.remember, s.email);
    save(n);
    return n;
  } catch { return null; }
}

/** Sends the password-reset email. Supabase answers the same whether or not the email exists. */
export async function recover(email: string, redirectTo: string): Promise<{ ok: true } | AuthFail> {
  try {
    const { res, data } = await post(`recover?redirect_to=${encodeURIComponent(redirectTo)}`, { email: email.trim() });
    if (!res.ok) { const f = fail(res.status, data); return f.kind === 'invalid' ? { ok: true } : f; }
    return { ok: true };
  } catch { return NETWORK; }
}

export async function updatePassword(token: string, password: string): Promise<{ ok: true } | AuthFail> {
  try {
    const { res, data } = await post('user', { password }, token, 'PUT');
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) return { ok: false, kind: 'other', message: 'This link has expired. Request a new one.' };
      if (res.status === 422) return { ok: false, kind: 'weak', message: data.msg || data.message || 'Choose a different, stronger password.' };
      return fail(res.status, data);
    }
    return { ok: true };
  } catch { return NETWORK; }
}

/** Revokes the refresh token on the server, then clears every local copy of the session. */
export async function signOut(): Promise<void> {
  const s = load();
  if (s) { try { await post('logout?scope=local', undefined, s.access_token); } catch { /* clear locally anyway */ } }
  clear();
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Keeps the access token fresh while the Lab is open. */
export function keepAlive(s: Session, onExpired: () => void) {
  clearTimeout(timer);
  const ms = Math.max(5_000, (s.expires_at - 90) * 1000 - Date.now());
  timer = setTimeout(async () => {
    const n = await refresh(s);
    if (n) keepAlive(n, onExpired);
    else if (navigator.onLine === false) keepAlive({ ...s, expires_at: Math.floor(Date.now() / 1000) + 120 }, onExpired);
    else onExpired();
  }, ms);
}

/** Server-side access check with the user's own token (no service key; RLS/RPCs decide). */
export async function checkAccess(token: string): Promise<{ ok: true; admin: boolean; allowed: boolean } | { ok: false; unauthorised: boolean }> {
  const c = need();
  const call = (fn: string) => fetch(`${c.url}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: c.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
  });
  try {
    const [p, d] = await Promise.all([call('lab_admin_preview_status'), call('lab_dashboard')]);
    if (p.status === 401 || d.status === 401) return { ok: false, unauthorised: true };
    const ps = (await p.json().catch(() => ({}))) as { ok?: boolean; is_admin?: boolean };
    const ds = (await d.json().catch(() => ({}))) as { ok?: boolean; entitlements?: unknown[]; subscription?: unknown };
    const admin = !!(ps.ok && ps.is_admin);
    const student = !!(ds.ok && ((ds.entitlements?.length ?? 0) > 0 || ds.subscription));
    return { ok: true, admin, allowed: admin || student };
  } catch { return { ok: false, unauthorised: false }; }
}

export type Fragment =
  | { kind: 'none' }
  | { kind: 'error'; code: string; description: string }
  | { kind: 'link'; type: string; access_token: string; refresh_token: string; expires_in: number };

/** Reads (and removes from the address bar) what Supabase puts after # on email links. */
export function readAuthFragment(): Fragment {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const search = new URLSearchParams(window.location.search);
  const p = new URLSearchParams(raw.includes('=') ? raw : '');
  const err = p.get('error') || search.get('error');
  const scrub = () => history.replaceState(null, '', window.location.pathname + '#/');
  if (err) {
    const out = { kind: 'error' as const, code: p.get('error_code') || search.get('error_code') || err, description: p.get('error_description') || search.get('error_description') || '' };
    scrub();
    return out;
  }
  const at = p.get('access_token');
  if (at) {
    const out = { kind: 'link' as const, type: p.get('type') || '', access_token: at, refresh_token: p.get('refresh_token') || '', expires_in: Number(p.get('expires_in') || 3600) };
    scrub();
    return out;
  }
  return { kind: 'none' };
}
