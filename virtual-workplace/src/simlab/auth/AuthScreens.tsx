import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import './auth.css';
import { PORTAL_URL } from '../links';
import * as auth from './session';

/**
 * JOVLIS Simulation Lab sign-in and account pages (approved design: Concept A, premium light
 * split-screen, with a dark theme). Every screen shares one layout: the learner photo and
 * Lab message on the left (58%), the form on the right (42%); on phones a compact photo banner
 * sits above the form.
 */

export type View =
  | { name: 'signin'; notice?: string | null }
  | { name: 'checking' }
  | { name: 'forgot' }
  | { name: 'forgot-sent'; email: string }
  | { name: 'reset'; token: string; activation: boolean }
  | { name: 'activated' }
  | { name: 'expired' }
  | { name: 'denied'; email: string }
  | { name: 'error'; code: string; description: string };

export const SUPPORT_URL: string = import.meta.env.VITE_SUPPORT_URL || 'https://jovlis.org/';
const IMG = './assets/images/';

function Visual() {
  return (
    <section className="ja-vis" aria-label="About the JOVLIS Simulation Lab">
      <div className="ja-shot">
        <picture>
          <source type="image/webp" srcSet={`${IMG}jovlis-lab-login-960.webp 960w, ${IMG}jovlis-lab-login.webp 1536w`} sizes="(max-width: 900px) 100vw, 58vw" />
          <img
            src={`${IMG}jovlis-lab-login.webp`}
            width={1536}
            height={1024}
            alt="A smiling JOVLIS learner wearing headphones works on a laptop, surrounded by panels for Personalised Learning, Practical Skills, Get Certified, Career Growth and Join a Community."
            fetchPriority="high"
            decoding="async"
          />
        </picture>
        <span className="ja-tag"><i aria-hidden="true" />JOVLIS Simulation Lab</span>
        <div className="ja-mbanner"><p>Your virtual workplace starts here.</p></div>
      </div>
      <div className="ja-msg">
        <p className="ja-h">Your virtual workplace starts here.</p>
        <p className="ja-lead">Learn. Practise. Build. Become career-ready.</p>
        <p className="ja-body">Experience professional tools, realistic workplace scenarios and practical assignments across five digital career programmes.</p>
      </div>
    </section>
  );
}

function ThemeButton() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const flip = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('jovlis.theme', next); } catch { /* private mode */ }
    setDark(!dark);
  };
  return (
    <button type="button" className="ja-tbtn" onClick={flip} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
      {dark ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      )}
    </button>
  );
}

function Shell({ title, sub, children, labelledBy = 'ja-title' }: { title: string; sub: ReactNode; children: ReactNode; labelledBy?: string }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.title = `${title} · JOVLIS Simulation Lab`; }, [title]);
  return (
    <main className="ja-page">
      <Visual />
      <section className="ja-auth" aria-labelledby={labelledBy}>
        <div className="ja-top"><span className="ja-lab"><b>Simulation Lab</b> · {title === 'Welcome back' ? 'Sign in' : title}</span><ThemeButton /></div>
        <div className="ja-wrap">
          <div className="ja-logo"><img src={`${IMG}jovlis-logo.webp`} width={360} height={356} alt="JOVLIS" /><span>School of Technology &amp; Digital Careers</span></div>
          <h1 id="ja-title" ref={h} tabIndex={-1}>{title}</h1>
          <p className="ja-sub">{sub}</p>
          {children}
          <div className="ja-links">
            <a href={PORTAL_URL}>← Return to Student Portal</a>
            <a href={SUPPORT_URL} target="_blank" rel="noopener">Contact Support</a>
          </div>
        </div>
        <footer>© {new Date().getFullYear()} JOVLIS School of Technology &amp; Digital Careers. All rights reserved.</footer>
      </section>
    </main>
  );
}

function Alert({ msg, kind = 'err' }: { msg: string | null; kind?: 'err' | 'info' | 'ok' }) {
  return <div role={kind === 'err' ? 'alert' : 'status'} aria-live="polite" className={`ja-alert ${msg ? 'show' : ''} ${kind}`}>{msg}</div>;
}

function Button({ busy, children, busyText }: { busy: boolean; children: ReactNode; busyText: string }) {
  return (
    <button className="ja-btn" type="submit" disabled={busy} aria-busy={busy}>
      <span className="ja-spin" aria-hidden="true" />
      <span>{busy ? busyText : children}</span>
    </button>
  );
}

function PasswordField({ id, label, value, set, autoComplete, describedBy }: { id: string; label: string; value: string; set: (v: string) => void; autoComplete: string; describedBy?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="ja-f">
      <label htmlFor={id}>{label}</label>
      <div className="ja-inp">
        <input id={id} name={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} required value={value} onChange={(e) => set(e.target.value)} aria-describedby={describedBy} />
        <button type="button" className="ja-eye" onClick={() => setShow(!show)} aria-pressed={show} aria-controls={id} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
      </div>
    </div>
  );
}

const NOTICES: Record<string, string> = {
  expired: 'Your session expired. Sign in again to continue where you left off.',
  'signed-out': 'You have signed out securely.',
  'password-set': 'Your password has been saved. Sign in with your new password.',
};

function SignInForm({ notice, onSignedIn, go }: { notice?: string | null; onSignedIn: (s: auth.Session) => void; go: (v: View) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) { setError('Enter your email address and password to continue.'); (email.trim() ? document.getElementById('ja-password') : emailRef.current)?.focus(); return; }
    setBusy(true); setError(null);
    const r = await auth.signIn(email, password, remember);
    if (!r.ok) { setBusy(false); setError(r.message); return; }
    onSignedIn(r.session);
  }

  return (
    <Shell title="Welcome back" sub="Sign in to your JOVLIS Simulation Lab and continue building your professional skills.">
      <form onSubmit={submit} noValidate>
        {error ? <Alert msg={error} /> : <Alert msg={notice ? NOTICES[notice] ?? null : null} kind="info" />}
        <div className="ja-f">
          <label htmlFor="ja-email">Email address</label>
          <input ref={emailRef} id="ja-email" name="email" type="email" inputMode="email" autoComplete="username" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <PasswordField id="ja-password" label="Password" value={password} set={setPassword} autoComplete="current-password" />
        <div className="ja-row">
          <label className="ja-chk" htmlFor="ja-remember"><input id="ja-remember" type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember me</label>
          <a href="#/forgot-password" onClick={(e) => { e.preventDefault(); go({ name: 'forgot' }); }}>Forgot password?</a>
        </div>
        <Button busy={busy} busyText="Signing in…">Sign in to Simulation Lab</Button>
        <p className="ja-secure"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>For authorised JOVLIS students and staff</p>
      </form>
    </Shell>
  );
}

function ForgotForm({ go }: { go: (v: View) => void }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter the email address you use for JOVLIS.'); return; }
    setBusy(true); setError(null);
    const r = await auth.recover(email, `${window.location.origin}${window.location.pathname}`);
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    go({ name: 'forgot-sent', email: email.trim() });
  }
  return (
    <Shell title="Reset your password" sub="Enter the email address on your JOVLIS account and we’ll send you a secure link to choose a new password.">
      <form onSubmit={submit} noValidate>
        <Alert msg={error} />
        <div className="ja-f">
          <label htmlFor="ja-email">Email address</label>
          <input id="ja-email" type="email" inputMode="email" autoComplete="username" placeholder="you@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </div>
        <Button busy={busy} busyText="Sending link…">Send reset link</Button>
        <p className="ja-back"><a href="#/" onClick={(e) => { e.preventDefault(); go({ name: 'signin' }); }}>Back to sign in</a></p>
      </form>
    </Shell>
  );
}

function SetPasswordForm({ token, activation, go }: { token: string; activation: boolean; go: (v: View) => void }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pw.length < 8) { setError('Use at least 8 characters.'); return; }
    if (pw !== pw2) { setError('The two passwords don’t match.'); return; }
    setBusy(true); setError(null);
    const r = await auth.updatePassword(token, pw);
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    auth.clear();
    auth.setNotice('password-set');
    go({ name: 'signin', notice: 'password-set' });
  }
  return (
    <Shell
      title={activation ? 'Activate your account' : 'Choose a new password'}
      sub={activation ? 'Welcome to JOVLIS. Create a password to activate your Simulation Lab account.' : 'Create a new password for your JOVLIS account. You’ll use it to sign in from now on.'}
    >
      <form onSubmit={submit} noValidate>
        <Alert msg={error} />
        <PasswordField id="ja-new" label="New password" value={pw} set={setPw} autoComplete="new-password" describedBy="ja-pwhint" />
        <p id="ja-pwhint" className="ja-hint">At least 8 characters. A short phrase is easier to remember and harder to guess.</p>
        <PasswordField id="ja-new2" label="Confirm new password" value={pw2} set={setPw2} autoComplete="new-password" />
        <Button busy={busy} busyText="Saving…">{activation ? 'Activate account' : 'Save new password'}</Button>
      </form>
    </Shell>
  );
}

function Message({ title, sub, action, onAction, secondary }: { title: string; sub: ReactNode; action: string; onAction: () => void; secondary?: ReactNode }) {
  return (
    <Shell title={title} sub={sub}>
      <button className="ja-btn" type="button" onClick={onAction}><span>{action}</span></button>
      {secondary && <p className="ja-back">{secondary}</p>}
    </Shell>
  );
}

const LINK_ERRORS: Record<string, string> = {
  otp_expired: 'This link has expired. Links in JOVLIS emails work once and for a limited time.',
  access_denied: 'This link is no longer valid. It may have been used already.',
};

export function AuthScreens({ initial, onSignedIn }: { initial: View; onSignedIn: (s: auth.Session) => void }) {
  const [view, setView] = useState<View>(initial);
  useEffect(() => { document.getElementById('ja-title')?.focus({ preventScroll: true }); }, [view.name]);
  const toSignIn = () => setView({ name: 'signin' });

  switch (view.name) {
    case 'signin': return <SignInForm notice={view.notice} onSignedIn={onSignedIn} go={setView} />;
    case 'forgot': return <ForgotForm go={setView} />;
    case 'forgot-sent':
      return <Message title="Check your email" sub={<>If <strong>{view.email}</strong> belongs to a JOVLIS account, a password reset link is on its way. It works once and expires soon. Check your spam folder if it doesn’t arrive within a few minutes.</>} action="Back to sign in" onAction={toSignIn} secondary={<a href="#/forgot-password" onClick={(e) => { e.preventDefault(); setView({ name: 'forgot' }); }}>Use a different email</a>} />;
    case 'reset': return <SetPasswordForm token={view.token} activation={view.activation} go={setView} />;
    case 'activated':
      return <Message title="Account activated" sub="Your JOVLIS account is confirmed. Sign in to open your Simulation Lab." action="Continue to sign in" onAction={toSignIn} />;
    case 'expired':
      return <Message title="Session expired" sub="For your security, you were signed out after a period without activity. Sign in again to pick up where you left off." action="Sign in again" onAction={toSignIn} />;
    case 'denied':
      return (
        <Message
          title="Access not available"
          sub={<>The account <strong>{view.email || 'you signed in with'}</strong> doesn’t have Simulation Lab access yet. The Lab opens to students with an active JOVLIS programme and to JOVLIS administrators. If you think this is a mistake, contact support.</>}
          action="Sign in with a different account"
          onAction={async () => { await auth.signOut(); toSignIn(); }}
        />
      );
    case 'error':
      return (
        <Message
          title="We couldn’t complete that"
          sub={LINK_ERRORS[view.code] ?? 'Something went wrong while checking your sign-in link. Request a new link, or sign in with your password.'}
          action="Request a new link"
          onAction={() => setView({ name: 'forgot' })}
          secondary={<a href="#/" onClick={(e) => { e.preventDefault(); toSignIn(); }}>Back to sign in</a>}
        />
      );
    case 'checking':
    default:
      return (
        <Shell title="Opening your Lab" sub="Checking your account…">
          <div className="ja-loading" role="status" aria-live="polite"><span className="ja-spin" aria-hidden="true" /> One moment</div>
        </Shell>
      );
  }
}
