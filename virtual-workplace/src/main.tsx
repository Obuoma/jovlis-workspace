import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import './styles/app.css';
import { PreferencesProvider } from './design-system/theme';
import { LabProvider, createLabApi } from './lab/LabContext';
import { MockLabApi } from './lab/mockApi';
import { seedDemo } from './lab/demo';
import { App } from './App';

const api = createLabApi();
// The offline preview seeds one fictional demonstration student before the first render.
const ready = api instanceof MockLabApi ? seedDemo(api) : Promise.resolve();
ready.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PreferencesProvider>
      <LabProvider api={api}>
        <App />
      </LabProvider>
    </PreferencesProvider>
  </StrictMode>,
));
