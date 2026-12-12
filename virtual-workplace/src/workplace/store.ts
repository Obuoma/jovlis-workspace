/**
 * Shared workplace data and event layer (Milestone 1).
 *
 * Every workplace application (CRM, Mail, Calendar, Documents, Drive, Projects, ...) reads and writes
 * records through ONE store. A record has an owning app, a kind and free-form data; records point at
 * each other by id (an email's task, a meeting's agenda, a contact's company). One user action can save
 * several records atomically, so a cross-app action ("schedule this meeting") either fully happens or not.
 *
 * Backends:
 *  - SupabaseBackend: the public.lab_ws_* RPCs on the dev project. Rows are private to the signed-in
 *    student (auth.uid()); the server also decides which apps the student may use.
 *  - LocalBackend: the offline demonstration build. Same contract, kept in this browser's localStorage.
 */
export type AppKey = 'crm' | 'mail' | 'calendar' | 'documents' | 'drive' | 'projects' | 'sheets' | 'chat' | 'forms' | 'helpdesk' | 'workplace';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface Rec<T = any> {
  id: string; app: AppKey; kind: string; seed_key: string | null; data: T; version: number;
  created_at: string; updated_at: string; deleted?: boolean;
}
export interface Activity { id: string | number; app: string; type: string; record_id: string | null; summary: string | null; payload: Record<string, unknown>; at: string }
export interface ActivityIn { app: AppKey; type: string; record_id?: string | null; summary?: string; payload?: Record<string, unknown> }
export interface AppDecision { allowed: boolean; reason?: string; unlocked_by?: string }
export interface Change { id?: string; app: AppKey; kind: string; data?: unknown; expected_version?: number; deleted?: boolean }
export interface SeedRec { id: string; app: AppKey; kind: string; seed_key: string; data: unknown }
export interface WsError { reason: string; message: string }
export type WsResult<T> = ({ ok: true } & T) | { ok: false; error: WsError };
export interface Boot { records: Rec[]; activity: Activity[]; apps: Record<string, AppDecision>; seed_version: number; usage: { records: number; bytes: number }; limits: { records: number; bytes: number } }
export interface ScenarioCheck { key: string; label: string; passed: boolean; observed?: number }
export interface ScenarioResult { started: boolean; meeting_id: string | null; checks: ScenarioCheck[] }

export interface WorkplaceBackend {
  readonly kind: 'local' | 'supabase';
  bootstrap(seed: SeedRec[], seedVersion: number): Promise<WsResult<Boot>>;
  save(changes: Change[], activity: ActivityIn[]): Promise<WsResult<{ records: Rec[] }>>;
  log(activity: ActivityIn[]): Promise<WsResult<Record<string, never>>>;
  reset(app?: AppKey | null): Promise<WsResult<{ records_reset: number }>>;
  scenarioCheck(): Promise<WsResult<ScenarioResult>>;
}

export const uuid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); });

export type Status = 'loading' | 'ready' | 'error';

/** In-memory mirror of the student's workplace with optimistic, all-or-nothing saves. */
export class WorkplaceStore {
  private recs = new Map<string, Rec>();
  activity: Activity[] = [];
  apps: Record<string, AppDecision> = {};
  usage = { records: 0, bytes: 0 };
  limits = { records: 5000, bytes: 25 * 1024 * 1024 };
  status: Status = 'loading';
  error: WsError | null = null;
  saving = 0;
  lastSavedAt: string | null = null;
  private listeners = new Set<() => void>();
  private serverVersion = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();
  private inflight = new Map<string, number>();
  private rev = 0;

  constructor(readonly backend: WorkplaceBackend, private seed: () => SeedRec[], private seedVersion: number) {}

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.rev;
  private emit() { this.rev++; this.listeners.forEach((l) => l()); }

  async load() {
    this.status = 'loading'; this.emit();
    const r = await this.backend.bootstrap(this.seed(), this.seedVersion);
    if (!r.ok) { this.status = 'error'; this.error = r.error; this.emit(); return; }
    this.recs = new Map(r.records.map((x) => [x.id, x]));
    this.serverVersion = new Map(r.records.map((x) => [x.id, x.version]));
    this.activity = r.activity; this.apps = r.apps; this.usage = r.usage; this.limits = r.limits;
    this.status = 'ready'; this.error = null; this.emit();
  }

  allowed(app: AppKey) { return this.apps[app]?.allowed ?? false; }
  get(id: string | null | undefined) { return id ? this.recs.get(id) : undefined; }
  bySeed(key: string) { for (const r of this.recs.values()) if (r.seed_key === key) return r; return undefined; }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  list<T = any>(kind: string, filter?: (r: Rec<T>) => boolean): Rec<T>[] {
    const out: Rec<T>[] = [];
    for (const r of this.recs.values()) if (r.kind === kind && !r.deleted && (!filter || filter(r as Rec<T>))) out.push(r as Rec<T>);
    return out;
  }
  all() { return [...this.recs.values()].filter((r) => !r.deleted); }

  /** Builds a new record (not yet saved) with a client id so related records can reference it in the same save. */
  draft<T>(app: AppKey, kind: string, data: T): Change & { id: string; data: T } { return { id: uuid(), app, kind, data }; }
  patch<T>(rec: Rec<T>, data: Partial<T>): Change { return { id: rec.id, app: rec.app, kind: rec.kind, data: { ...rec.data, ...data }, expected_version: rec.version }; }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  remove(rec: Rec<any>): Change { return { id: rec.id, app: rec.app, kind: rec.kind, deleted: true, expected_version: rec.version }; }

  /** Applies changes locally at once, then on the server. Reverts and reports if the server refuses. */
  async save(changes: Change[], activity: ActivityIn[] = []): Promise<boolean> {
    if (!changes.length && !activity.length) return true;
    const before = new Map<string, Rec | undefined>();
    const now = new Date().toISOString();
    for (const c of changes) {
      const id = c.id ?? uuid(); c.id = id;
      const prev = this.recs.get(id);
      before.set(id, prev);
      if (c.deleted) { if (prev) this.recs.set(id, { ...prev, deleted: true }); continue; }
      this.recs.set(id, prev
        ? { ...prev, data: (c.data ?? prev.data) as Record<string, unknown>, updated_at: now }
        : { id, app: c.app, kind: c.kind, seed_key: null, data: (c.data ?? {}) as Record<string, unknown>, version: 0, created_at: now, updated_at: now });
    }
    const optimisticActs: Activity[] = activity.map((a, i) => ({ id: `local-${now}-${i}`, app: a.app, type: a.type, record_id: a.record_id ?? null, summary: a.summary ?? null, payload: a.payload ?? {}, at: now }));
    this.activity = [...optimisticActs.reverse(), ...this.activity].slice(0, 400);
    this.saving++; this.error = null; this.emit();
    // Saves go out one at a time; each carries the version this browser last saw from the server,
    // so an edit made elsewhere in between is reported as a conflict instead of being overwritten.
    const send = async () => {
      for (const c of changes) {
        const known = c.id ? this.serverVersion.get(c.id) : undefined;
        if (known !== undefined) c.expected_version = known; else delete c.expected_version;
      }
      return changes.length ? this.backend.save(changes, activity) : this.backend.log(activity).then((x) => (x.ok ? { ok: true as const, records: [] as Rec[] } : x));
    };
    const ids = changes.map((c) => c.id!);
    ids.forEach((id) => this.inflight.set(id, (this.inflight.get(id) ?? 0) + 1));
    const pending = this.queue.then(send, send);
    this.queue = pending.then(() => undefined, () => undefined);
    const r = await pending;
    ids.forEach((id) => this.inflight.set(id, (this.inflight.get(id) ?? 1) - 1));
    this.saving--;
    if (!r.ok) {
      for (const [id, prev] of before) { if (prev) this.recs.set(id, prev); else this.recs.delete(id); }
      this.activity = this.activity.filter((a) => !optimisticActs.includes(a));
      this.error = r.error; this.emit();
      return false;
    }
    for (const rec of r.records) {
      this.serverVersion.set(rec.id, rec.version);
      // a later save of the same record is still queued: keep the newer local data, take the server's version
      const cur = this.recs.get(rec.id);
      this.recs.set(rec.id, cur && (this.inflight.get(rec.id) ?? 0) > 0 ? { ...rec, data: cur.data, deleted: cur.deleted } : rec);
    }
    this.lastSavedAt = new Date().toISOString();
    this.emit();
    return true;
  }
  log(activity: ActivityIn[]) { return this.save([], activity); }
  clearError() { this.error = null; this.emit(); }

  async reset(app?: AppKey | null) {
    const r = await this.backend.reset(app ?? null);
    if (!r.ok) { this.error = r.error; this.emit(); return false; }
    await this.load();
    return true;
  }
}

// ------------------------------------------------------------------ Supabase backend
export class SupabaseBackend implements WorkplaceBackend {
  readonly kind = 'supabase' as const;
  constructor(private url: string, private key: string, private token: () => string | null) {}
  private async rpc<T>(fn: string, args: Record<string, unknown>): Promise<WsResult<T>> {
    let res: Response;
    try {
      res = await fetch(`${this.url}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: this.key, Authorization: `Bearer ${this.token() ?? this.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
    } catch {
      return { ok: false, error: { reason: 'network', message: 'You appear to be offline. Your last change was not saved; try again when you are back online.' } };
    }
    if (!res.ok) {
      return { ok: false, error: res.status === 401
        ? { reason: 'not_signed_in', message: 'Your session has expired. Sign in again; your saved work is safe.' }
        : { reason: 'server', message: 'The workplace server could not save that change. Try again.' } };
    }
    return (await res.json()) as WsResult<T>;
  }
  bootstrap(seed: SeedRec[], seedVersion: number) { return this.rpc<Boot>('lab_ws_bootstrap', { p_seed: seed, p_seed_version: seedVersion }); }
  save(changes: Change[], activity: ActivityIn[]) { return this.rpc<{ records: Rec[] }>('lab_ws_save', { p_records: changes, p_activity: activity }); }
  log(activity: ActivityIn[]) { return this.rpc<Record<string, never>>('lab_ws_log', { p_activity: activity }); }
  reset(app?: AppKey | null) { return this.rpc<{ records_reset: number }>('lab_ws_reset', { p_app: app ?? null }); }
  scenarioCheck() { return this.rpc<ScenarioResult>('lab_ws_scenario_check', { p_scenario: 'va.exec_meeting' }); }
}
