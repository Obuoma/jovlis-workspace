import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import '../styles/app.css';
import { PreferencesProvider } from '../design-system/theme';
import { LabProvider, createLabApi } from '../lab/LabContext';
import { MockLabApi } from '../lab/mockApi';
import { seedDemo } from '../lab/demo';
import { SimLabApp } from './SimLabApp';
import { AuthScreens, type View } from './auth/AuthScreens';
import * as auth from './auth/session';

const api = createLabApi();
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const supabaseUrl = env.VITE_SUPABASE_URL;
const supabaseKey = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const useRealAuth = !(api instanceof MockLabApi) && !!supabaseUrl && !!supabaseKey;

const root = createRoot(document.getElementById('root')!);
const mount = (node: ReactNode) => root.render(<StrictMode>{node}</StrictMode>);

let screen = 0;
function showAuth(view: View) {
  screen += 1;
  mount(<AuthScreens key={screen} initial={view} onSignedIn={(s) => void enter(s)} />);
}

function showLab() {
  if (!window.location.hash) window.location.hash = '/';
  const ready = api instanceof MockLabApi ? seedDemo(api) : Promise.resolve();
  ready.then(() =>
    mount(
      <PreferencesProvider>
        <LabProvider api={api}>
          <SimLabApp />
        </LabProvider>
      </PreferencesProvider>,
    ),
  );
}

const expire = () => { auth.clear(); auth.setNotice('expired'); window.location.reload(); };

/** After a successful sign-in (or a restored session): check access on the server, then open the Lab. */
async function enter(s: auth.Session, retried = false): Promise<void> {
  showAuth({ name: 'checking' });
  const a = await auth.checkAccess(s.access_token);
  if (!a.ok && a.unauthorised) {
    const n = retried ? null : await auth.refresh(s);
    if (n) return enter(n, true);
    auth.clear();
    return showAuth({ name: 'expired' });
  }
  if (a.ok && !a.allowed) return showAuth({ name: 'denied', email: s.email });
  // Role-based landing: the server decides who is an administrator (lab_admin_preview_status).
  // Administrators open the Workspace Overview with the preview controls; students open their
  // Workspace Overview. Either returns to the Lab page they asked for before signing in.
  const back = auth.takeReturn();
  history.replaceState(null, '', window.location.pathname + (back ?? '#/'));
  auth.keepAlive(s, expire);
  showLab();
}

async function boot() {
  if (!useRealAuth) return showLab();
  auth.configure({ url: supabaseUrl!, key: supabaseKey! });

  // Links from JOVLIS emails (password reset, invitation, confirmation) arrive with #access_token=… or #error=…
  const frag = auth.readAuthFragment();
  if (frag.kind === 'error') return showAuth({ name: 'error', code: frag.code, description: frag.description });
  if (frag.kind === 'link') {
    if (frag.type === 'recovery') return showAuth({ name: 'reset', token: frag.access_token, activation: false });
    if (frag.type === 'invite') return showAuth({ name: 'reset', token: frag.access_token, activation: true });
    return showAuth({ name: 'activated' });
  }
  const route = window.location.hash.replace(/^#/, '');
  if (route === '/forgot-password') return showAuth({ name: 'forgot' });

  let s = auth.load();
  if (!s) {
    auth.rememberReturn(window.location.hash);
    const notice = auth.takeNotice();
    return showAuth(notice === 'expired' ? { name: 'expired' } : { name: 'signin', notice });
  }
  if (auth.isExpired(s)) {
    s = await auth.refresh(s);
    if (!s) { auth.clear(); return showAuth({ name: 'expired' }); }
  } else auth.save(s);
  return enter(s);
}

// A laptop that slept past the token's lifetime: refresh on return, or show "Session expired".
document.addEventListener('visibilitychange', async () => {
  if (!useRealAuth || document.visibilityState !== 'visible') return;
  const s = auth.load();
  if (s && auth.isExpired(s)) { const n = await auth.refresh(s); if (n) auth.keepAlive(n, expire); else expire(); }
});

void boot();

// An email link opened in a tab that already shows the Lab only changes the #fragment: re-run boot.
window.addEventListener('hashchange', () => {
  if (useRealAuth && /(^|[#&/])(access_token|error)=/.test(window.location.hash)) window.location.reload();
});
