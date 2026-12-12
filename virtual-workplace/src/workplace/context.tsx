import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { WorkplaceStore, SupabaseBackend, type WorkplaceBackend } from './store';
import { LocalBackend } from './local';
import { buildSeed, SEED_VERSION } from './seed';

const Ctx = createContext<WorkplaceStore | null>(null);

export function createWorkplaceBackend(): WorkplaceBackend {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  if (env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY)
    return new SupabaseBackend(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, () => sessionStorage.getItem('jovlis.access_token'));
  return new LocalBackend();
}

export function WorkplaceProvider({ backend, children }: { backend?: WorkplaceBackend; children: ReactNode }) {
  const store = useMemo(() => new WorkplaceStore(backend ?? createWorkplaceBackend(), () => buildSeed(), SEED_VERSION), [backend]);
  useEffect(() => { void store.load(); }, [store]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

/** The shared store; components re-render whenever any record changes. */
export function useWorkplace(): WorkplaceStore {
  const s = useContext(Ctx);
  if (!s) throw new Error('useWorkplace must be used inside <WorkplaceProvider>');
  useSyncExternalStore(s.subscribe, s.snapshot);
  return s;
}
