import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { LabApi } from './api';
import { MockLabApi } from './mockApi';
import { SupabaseLabApi } from './supabaseApi';

const Ctx = createContext<LabApi | null>(null);

/** Uses the dev Supabase project when configured, otherwise the offline placeholder fixture. */
export function createLabApi(): LabApi {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (url && key) return new SupabaseLabApi(url, key, () => sessionStorage.getItem('jovlis.access_token'));
  return new MockLabApi();
}

export function LabProvider({ api, children }: { api?: LabApi; children: ReactNode }) {
  const value = useMemo(() => api ?? createLabApi(), [api]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useLab(): LabApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLab must be used inside <LabProvider>');
  return v;
}
