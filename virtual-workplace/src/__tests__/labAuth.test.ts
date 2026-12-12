import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../simlab/auth/session';

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('Simulation Lab sign-in session', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); auth.configure({ url: 'https://example.supabase.co', key: 'pk' }); vi.restoreAllMocks(); });

  it('signs in, mirrors the token for the Lab API and keeps a remembered session in localStorage', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, user: { email: 'a@b.co' } }));
    const r = await auth.signIn(' a@b.co ', 'pw', true);
    expect(r.ok).toBe(true);
    expect(sessionStorage.getItem(auth.TOKEN_KEY)).toBe('AT');
    expect(localStorage.getItem('jovlis.lab.session')).toContain('RT');
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toBe('https://example.supabase.co/auth/v1/token?grant_type=password');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ email: 'a@b.co', password: 'pw' });
  });

  it('keeps an unremembered session out of localStorage', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }));
    await auth.signIn('a@b.co', 'pw', false);
    expect(localStorage.getItem('jovlis.lab.session')).toBeNull();
    expect(auth.load()?.access_token).toBe('AT');
  });

  it('explains invalid credentials, unconfirmed accounts and rate limits', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => json(400, { error_code: 'invalid_credentials' }))
      .mockImplementationOnce(() => json(400, { error_code: 'email_not_confirmed' }))
      .mockImplementationOnce(() => json(429, {}));
    expect(await auth.signIn('a@b.co', 'x', true)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(await auth.signIn('a@b.co', 'x', true)).toMatchObject({ ok: false, kind: 'unconfirmed' });
    expect(await auth.signIn('a@b.co', 'x', true)).toMatchObject({ ok: false, kind: 'rate' });
    expect(sessionStorage.getItem(auth.TOKEN_KEY)).toBeNull();
  });

  it('signs out on the server and clears every copy', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }));
    await auth.signIn('a@b.co', 'pw', true);
    f.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
    await auth.signOut();
    expect(String(f.mock.calls[1][0])).toContain('/auth/v1/logout');
    expect(auth.load()).toBeNull();
    expect(sessionStorage.getItem(auth.TOKEN_KEY)).toBeNull();
  });

  it('reads recovery and error links and removes tokens from the address bar', () => {
    window.history.replaceState(null, '', '/#access_token=T&refresh_token=R&expires_in=3600&type=recovery');
    expect(auth.readAuthFragment()).toMatchObject({ kind: 'link', type: 'recovery', access_token: 'T' });
    expect(window.location.hash).toBe('#/');
    window.history.replaceState(null, '', '/#error=access_denied&error_code=otp_expired&error_description=expired');
    expect(auth.readAuthFragment()).toMatchObject({ kind: 'error', code: 'otp_expired' });
    window.history.replaceState(null, '', '/#/apps');
    expect(auth.readAuthFragment()).toEqual({ kind: 'none' });
  });

  it('lets administrators and entitled students in, and refuses accounts with no Lab access', async () => {
    const answer = (admin: boolean, ents: unknown[], sub: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation((u) =>
      String(u).includes('preview_status') ? json(200, { ok: true, is_admin: admin }) : json(200, { ok: true, entitlements: ents, subscription: sub }));
    answer(true, [], null);
    expect(await auth.checkAccess('T')).toEqual({ ok: true, admin: true, allowed: true });
    vi.restoreAllMocks(); answer(false, [{ programme: 'CRM' }], null);
    expect(await auth.checkAccess('T')).toEqual({ ok: true, admin: false, allowed: true });
    vi.restoreAllMocks(); answer(false, [], null);
    expect(await auth.checkAccess('T')).toEqual({ ok: true, admin: false, allowed: false });
  });
  it('BUG-14: several refresh requests at once send one refresh, and a refused refresh adopts the session another tab saved', async () => {
    const old = { access_token: 'A0', refresh_token: 'R0', expires_at: Math.floor(Date.now() / 1000) - 10, email: 'a@b.co', remember: true };
    auth.save(old);
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(200, { access_token: 'A1', refresh_token: 'R1', expires_in: 3600 }));
    const [x, y, z] = await Promise.all([auth.refresh(old), auth.refresh(old), auth.refresh(old)]);
    expect(f).toHaveBeenCalledTimes(1);
    expect([x?.access_token, y?.access_token, z?.access_token]).toEqual(['A1', 'A1', 'A1']);
    // A stale tab still holding R0: the stored session is newer, so it is adopted without a request.
    f.mockClear();
    expect((await auth.refresh(old))?.access_token).toBe('A1');
    expect(f).not.toHaveBeenCalled();
    // The server refuses (token already rotated) while another tab saves a fresh session meanwhile.
    auth.save({ ...old, access_token: 'A2', refresh_token: 'R2' });
    f.mockImplementation(() => { auth.save({ ...old, access_token: 'A3', refresh_token: 'R3', expires_at: Math.floor(Date.now() / 1000) + 3600 }); return json(400, { error_code: 'refresh_token_already_used' }); });
    expect((await auth.refresh(auth.load()!))?.access_token).toBe('A3');
    expect(sessionStorage.getItem(auth.TOKEN_KEY)).toBe('A3');
  });
});
