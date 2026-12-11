import { StrictMode } from 'react';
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
import { SignIn } from './SignIn';

if (!window.location.hash) window.location.hash = '/';
const api = createLabApi();
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const supabaseUrl = env.VITE_SUPABASE_URL;
const supabaseKey = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const needsSignIn = !(api instanceof MockLabApi) && supabaseUrl && supabaseKey && !sessionStorage.getItem('jovlis.access_token');

function mount(node: React.ReactNode) {
  createRoot(document.getElementById('root')!).render(<StrictMode>{node}</StrictMode>);
}

if (needsSignIn) {
  mount(
    <SignIn
      url={supabaseUrl!}
      anonKey={supabaseKey!}
      onSignedIn={() => window.location.reload()}
    />,
  );
} else {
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
