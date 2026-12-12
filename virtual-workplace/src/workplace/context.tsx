import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { WorkplaceStore, SupabaseBackend, type WorkplaceBackend } from './store';
import { LocalBackend } from './local';
import { buildSeed, SEED_VERSION } from './seed';
import { SimEngine } from '../sim/engine';
import '../learn/watchBuild'; // registers the Watch and Build exercise templates

const Ctx = createContext<WorkplaceStore | null>(null);
const SimCtx = createContext<SimEngine | null>(null);

export function createWorkplaceBackend(): WorkplaceBackend {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  if (env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY)
    return new SupabaseBackend(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, () => sessionStorage.getItem('jovlis.access_token'));
  return new LocalBackend();
}

export function WorkplaceProvider({ backend, children }: { backend?: WorkplaceBackend; children: ReactNode }) {
  const store = useMemo(() => new WorkplaceStore(backend ?? createWorkplaceBackend(), () => buildSeed(), SEED_VERSION), [backend]);
  const engine = useMemo(() => new SimEngine(store), [store]);
  useEffect(() => { void store.load(); }, [store]);
  // the engine listens to the applications, keeps the shared clock and runs anything that has fallen due
  useEffect(() => {
    const detach = engine.attach();
    let lastWs: string | null | undefined;
    const sync = () => {
      engine.syncClock();
      // catch up once whenever a workspace (re)loads: replies that fell due while the student was away arrive now
      if (store.status === 'ready' && store.workspace.id !== lastWs) { lastWs = store.workspace.id; if (engine.active() && !store.workspace.locked) void engine.processDue(); }
    };
    const unsub = store.subscribe(sync);
    const timer = setInterval(() => { if (store.status === 'ready' && engine.active() && !store.workspace.locked) void engine.processDue(); }, 15000);
    return () => { detach(); unsub(); clearInterval(timer); };
  }, [store, engine]);
  return <Ctx.Provider value={store}><SimCtx.Provider value={engine}>{children}</SimCtx.Provider></Ctx.Provider>;
}

/** The simulation engine bound to the open workspace. */
export function useSim(): SimEngine {
  const e = useContext(SimCtx);
  if (!e) throw new Error('useSim must be used inside <WorkplaceProvider>');
  useSyncExternalStore(e.ws.subscribe, e.ws.snapshot);
  return e;
}

/** The shared store; components re-render whenever any record changes. */
export function useWorkplace(): WorkplaceStore {
  const s = useContext(Ctx);
  if (!s) throw new Error('useWorkplace must be used inside <WorkplaceProvider>');
  useSyncExternalStore(s.subscribe, s.snapshot);
  return s;
}
