import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import './styles/app.css';
import { PreferencesProvider } from './design-system/theme';
import { LabProvider } from './lab/LabContext';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PreferencesProvider>
      <LabProvider>
        <App />
      </LabProvider>
    </PreferencesProvider>
  </StrictMode>,
);
