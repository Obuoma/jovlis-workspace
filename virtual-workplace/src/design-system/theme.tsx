import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { localPreferenceStore, type Preferences, type PreferenceStore, type ThemePreference } from './preferences';

export type ResolvedTheme = 'light' | 'dark';

export function resolveTheme(pref: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (pref === 'system') return systemDark ? 'dark' : 'light';
  return pref;
}

interface Ctx {
  prefs: Preferences;
  resolved: ResolvedTheme;
  setPref: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
}

const PrefContext = createContext<Ctx | null>(null);

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function PreferencesProvider({ children, store = localPreferenceStore }: { children: ReactNode; store?: PreferenceStore }) {
  const [prefs, setPrefs] = useState<Preferences>(() => store.load());
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  // Follow the device when the student chose System Default.
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);

  const resolved = resolveTheme(prefs.theme, systemDark);

  // Switching theme only changes one attribute: no reload, no lost work.
  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.lowbandwidth = String(prefs.lowBandwidth);
  }, [resolved, prefs.lowBandwidth]);

  useEffect(() => store.save(prefs), [prefs, store]);

  const setPref = useCallback(<K extends keyof Preferences>(key: K, value: Preferences[K]) => {
    setPrefs((p) => ({ ...p, [key]: value }));
  }, []);

  const value = useMemo(() => ({ prefs, resolved, setPref }), [prefs, resolved, setPref]);
  return <PrefContext.Provider value={value}>{children}</PrefContext.Provider>;
}

export function usePreferences(): Ctx {
  const ctx = useContext(PrefContext);
  if (!ctx) throw new Error('usePreferences must be used inside <PreferencesProvider>');
  return ctx;
}
