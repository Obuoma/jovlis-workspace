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
export type AppKey = 'crm' | 'mail' | 'calendar' | 'documents' | 'drive' | 'projects' | 'sheets' | 'chat' | 'forms' | 'helpdesk' | 'workplace' | 'vault';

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

/** One isolated business environment. The programme workspace has id null. */
export type WorkspaceType = 'programme' | 'task' | 'assessment' | 'demo';
export interface WorkspaceInfo { id: string | null; type: WorkspaceType; title: string; environment?: EnvKey; programme?: string | null; scenario_key?: string | null; seed?: string | null; parent_id?: string | null; status: 'active' | 'submitted' | 'archived'; locked: boolean; created_at?: string; records?: number; snapshots?: number }
export interface SnapshotInfo { id: string; label: string; kind: string; records: number; created_at: string }
export interface AssessmentRow { id: string; workspace_id: string | null; scenario_key: string; mode: string; score: number; passed: boolean; remediation: boolean; breakdown: Record<string, unknown>; submitted_at: string;
  /** 'server' = graded by the lab-grade Edge Function from the saved records (formal); 'client' = browser-calculated (practice only) */
  graded_by?: 'client' | 'server'; client_score?: number | null; integrity_ok?: boolean }
export interface ServerGrade { assessment_id: string; locked: boolean; graded_by: 'server'; grader: string; score: number; passed: boolean; remediation: boolean; integrity_ok: boolean; client_score: number | null }
export interface HistoryRow { version: number; data: unknown; deleted: boolean; changed_at: string }
// ---------------------------------------------------------------- Phase 1 safety contract
export type EnvKey = 'learning' | 'simulation' | 'project' | 'assessment';
export interface EnvInfo { key: EnvKey; name: string; status: 'active' | 'planned'; description: string; allowed: boolean; reason: string; modes: string[];
  assistance: { assistant: boolean | string; hints: boolean; playbook: boolean; academy: boolean; step_checklist: boolean }; assessment: Record<string, unknown> }
export interface EnvAccess { admin: boolean; environments: EnvInfo[]; scenarios: Record<string, { allowed: boolean; reason?: string }> }
export interface DatasetInstance { id: string; dataset: string; title: string; company: string; version: number; fingerprint: string; rows: number; permitted_transformations: string[]; issued_at?: string; imports?: { file: string; rows: number; matched: string; at: string }[] }
export interface ImportCheck { import_id: string; matched: 'approved' | 'approved_subset' | 'partly_unapproved' | 'no_dataset'; rows: number; approved_rows: number; unknown_rows: number }
export interface SafetyEvent { id: string; user_id?: string; email?: string; workspace?: string | null; workspace_id?: string | null; environment?: string | null; channel: string; app: string | null; kinds: string[]; rules?: string[]; redacted_preview: string; context?: Record<string, unknown>; status: 'open' | 'false_positive' | 'confirmed' | 'dismissed'; review_note?: string | null; created_at: string; previous_events?: number }
export interface DatasetEntry { key: string; title: string; company: string; description: string; version: number; status: string; programmes: string[]; min_level: number; permitted_transformations: string[]; approved_by: string; versions: { version: number; generator: string; records: number | null; notes: string }[] | null; instances: number; imports: number; unapproved_imports: number }
export interface SafetyBackend {
  envAccess(): Promise<WsResult<EnvAccess>>;
  issueDataset(workspace: string): Promise<WsResult<{ instance: DatasetInstance | null }>>;
  datasetInstance(workspace: string): Promise<WsResult<{ instance: DatasetInstance | null }>>;
  datasetImport(workspace: string | null, file: string, fingerprint: string, emails: string[], phoneKeys: string[]): Promise<WsResult<ImportCheck>>;
  guardCheck(channel: string, text: string, workspace: string | null, app?: string): Promise<WsResult<Record<string, never>>>;
  mySafetyEvents(): Promise<WsResult<{ events: SafetyEvent[] }>>;
  adminSafetyQueue(status: string | null): Promise<WsResult<{ events: SafetyEvent[]; counts: Record<string, number> }>>;
  adminSafetyReview(id: string, decision: 'false_positive' | 'confirmed' | 'dismissed' | 'open', note?: string): Promise<WsResult<Record<string, never>>>;
  adminDatasets(): Promise<WsResult<{ datasets: DatasetEntry[] }>>;
}

export const PROGRAMME_WS: WorkspaceInfo = { id: null, type: 'programme', title: 'Programme workspace', status: 'active', locked: false };

export interface WorkplaceBackend extends SafetyBackend {
  readonly kind: 'local' | 'supabase';
  bootstrap(seed: SeedRec[], seedVersion: number, workspace?: string | null, useLast?: boolean): Promise<WsResult<Boot & { workspace?: WorkspaceInfo }>>;
  save(changes: Change[], activity: ActivityIn[], workspace?: string | null): Promise<WsResult<{ records: Rec[] }>>;
  log(activity: ActivityIn[], workspace?: string | null): Promise<WsResult<Record<string, never>>>;
  reset(app?: AppKey | null, workspace?: string | null): Promise<WsResult<{ records_reset: number }>>;
  scenarioCheck(): Promise<WsResult<ScenarioResult>>;
  // workspace manager
  workspaces(): Promise<WsResult<{ workspaces: WorkspaceInfo[]; active: string | null }>>;
  createWorkspace(type: Exclude<WorkspaceType, 'programme'>, title: string, opts?: { programme?: string; scenario_key?: string; seed?: string; parent?: string | null; environment?: EnvKey }): Promise<WsResult<{ workspace: WorkspaceInfo }>>;
  archiveWorkspace(id: string): Promise<WsResult<Record<string, never>>>;
  snapshot(workspace: string | null, label: string, kind?: string): Promise<WsResult<{ snapshot_id: string; records: number }>>;
  snapshots(workspace: string | null): Promise<WsResult<{ snapshots: SnapshotInfo[] }>>;
  restore(snapshot: string): Promise<WsResult<{ records: number; hidden: number }>>;
  branch(snapshot: string, title: string, type?: 'task' | 'assessment'): Promise<WsResult<{ workspace: WorkspaceInfo; records: number }>>;
  history(record: string): Promise<WsResult<{ history: HistoryRow[] }>>;
  submit(workspace: string | null, scenario: string, mode: string, score: number, passed: boolean, remediation: boolean, breakdown: unknown): Promise<WsResult<{ assessment_id: string; locked: boolean }>>;
  assessments(workspace?: string | null): Promise<WsResult<{ assessments: AssessmentRow[] }>>;
  /** Formal grading on the server (Supabase only). Offline there is no server, so nothing is formal. */
  grade?(workspace: string | null, runId: string | null, clientScore: number): Promise<WsResult<ServerGrade>>;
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
  /** the workspace these records belong to; every save goes to it */
  workspace: WorkspaceInfo = PROGRAMME_WS;
  private wanted: { id: string | null; useLast: boolean } = { id: null, useLast: true };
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
    const r = await this.backend.bootstrap(this.seed(), this.seedVersion, this.wanted.id, this.wanted.useLast);
    if (!r.ok) { this.status = 'error'; this.error = r.error; this.emit(); return; }
    this.workspace = r.workspace ?? PROGRAMME_WS;
    this.wanted = { id: this.workspace.id, useLast: false };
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
      const wsId = this.workspace.id;
      return changes.length ? this.backend.save(changes, activity, wsId) : this.backend.log(activity, wsId).then((x) => (x.ok ? { ok: true as const, records: [] as Rec[] } : x));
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

  /** Open another of the student's workspaces (null = programme workspace). */
  async switchWorkspace(id: string | null) {
    await this.queue;
    this.wanted = { id, useLast: false };
    this.recs = new Map(); this.serverVersion = new Map(); this.activity = [];
    await this.load();
  }

  /** Saves more than the server accepts in one call, in order, in chunks. Not atomic across chunks. */
  async saveMany(changes: Change[], activity: ActivityIn[] = [], chunk = 180): Promise<boolean> {
    if (changes.length <= chunk) return this.save(changes, activity);
    for (let i = 0; i < changes.length; i += chunk) {
      const ok = await this.save(changes.slice(i, i + chunk), i + chunk >= changes.length ? activity : []);
      if (!ok) return false;
    }
    return true;
  }

  async reset(app?: AppKey | null) {
    const r = await this.backend.reset(app ?? null, this.workspace.id);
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
  bootstrap(seed: SeedRec[], seedVersion: number, workspace: string | null = null, useLast = false) { return this.rpc<Boot & { workspace?: WorkspaceInfo }>('lab_ws_bootstrap', { p_seed: seed, p_seed_version: seedVersion, p_workspace: workspace, p_use_last: useLast }); }
  save(changes: Change[], activity: ActivityIn[], workspace: string | null = null) { return this.rpc<{ records: Rec[] }>('lab_ws_save', { p_records: changes, p_activity: activity, p_workspace: workspace }); }
  log(activity: ActivityIn[], workspace: string | null = null) { return this.rpc<Record<string, never>>('lab_ws_log', { p_activity: activity, p_workspace: workspace }); }
  reset(app?: AppKey | null, workspace: string | null = null) { return this.rpc<{ records_reset: number }>('lab_ws_reset', { p_app: app ?? null, p_workspace: workspace }); }
  scenarioCheck() { return this.rpc<ScenarioResult>('lab_ws_scenario_check', { p_scenario: 'va.exec_meeting' }); }
  workspaces() { return this.rpc<{ workspaces: WorkspaceInfo[]; active: string | null }>('lab_ws_workspaces', {}); }
  createWorkspace(type: Exclude<WorkspaceType, 'programme'>, title: string, o: { programme?: string; scenario_key?: string; seed?: string; parent?: string | null; environment?: EnvKey } = {}) {
    const args = { p_type: type, p_title: title, p_programme: o.programme ?? null, p_scenario_key: o.scenario_key ?? null, p_seed: o.seed ?? null, p_parent: o.parent ?? null };
    return o.environment
      ? this.rpc<{ workspace: WorkspaceInfo }>('lab_ws_create_in', { p_environment: o.environment, ...args })
      : this.rpc<{ workspace: WorkspaceInfo }>('lab_ws_create_workspace', args);
  }
  // ---------------------------------------------------------------- Phase 1 safety (server decides)
  envAccess() { return this.rpc<EnvAccess>('lab_env_access', {}); }
  async issueDataset(workspace: string): Promise<WsResult<{ instance: DatasetInstance | null }>> {
    try {
      const res = await fetch(`${this.url}/functions/v1/lab-dataset`, {
        method: 'POST', headers: { apikey: this.key, Authorization: `Bearer ${this.token() ?? ''}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace_id: workspace }),
      });
      return (await res.json()) as WsResult<{ instance: DatasetInstance | null }>;
    } catch { return { ok: false, error: { reason: 'network', message: 'The approved dataset could not be issued. Check your connection and try again.' } }; }
  }
  datasetInstance(workspace: string) { return this.rpc<{ instance: DatasetInstance | null }>('lab_dataset_instance', { p_workspace: workspace }); }
  datasetImport(workspace: string | null, file: string, fingerprint: string, emails: string[], phoneKeys: string[]) {
    return this.rpc<ImportCheck>('lab_dataset_import', { p_workspace: workspace, p_file_name: file, p_fingerprint: fingerprint, p_emails: emails, p_phone_keys: phoneKeys });
  }
  guardCheck(channel: string, text: string, workspace: string | null, app?: string) { return this.rpc<Record<string, never>>('lab_guard_check', { p_channel: channel, p_text: text, p_workspace: workspace, p_app: app ?? null }); }
  mySafetyEvents() { return this.rpc<{ events: SafetyEvent[] }>('lab_my_safety_events', {}); }
  adminSafetyQueue(status: string | null) { return this.rpc<{ events: SafetyEvent[]; counts: Record<string, number> }>('lab_admin_safety_queue', { p_status: status, p_limit: 200 }); }
  adminSafetyReview(id: string, decision: 'false_positive' | 'confirmed' | 'dismissed' | 'open', note?: string) { return this.rpc<Record<string, never>>('lab_admin_safety_review', { p_event: id, p_decision: decision, p_note: note ?? null }); }
  adminDatasets() { return this.rpc<{ datasets: DatasetEntry[] }>('lab_admin_datasets', {}); }
  archiveWorkspace(id: string) { return this.rpc<Record<string, never>>('lab_ws_archive_workspace', { p_workspace: id }); }
  snapshot(workspace: string | null, label: string, kind = 'manual') { return this.rpc<{ snapshot_id: string; records: number }>('lab_ws_snapshot', { p_workspace: workspace, p_label: label, p_kind: kind }); }
  snapshots(workspace: string | null) { return this.rpc<{ snapshots: SnapshotInfo[] }>('lab_ws_snapshots', { p_workspace: workspace }); }
  restore(snapshot: string) { return this.rpc<{ records: number; hidden: number }>('lab_ws_restore', { p_snapshot: snapshot }); }
  branch(snapshot: string, title: string, type: 'task' | 'assessment' = 'task') { return this.rpc<{ workspace: WorkspaceInfo; records: number }>('lab_ws_branch', { p_snapshot: snapshot, p_title: title, p_type: type }); }
  history(record: string) { return this.rpc<{ history: HistoryRow[] }>('lab_ws_history', { p_record: record }); }
  submit(workspace: string | null, scenario: string, mode: string, score: number, passed: boolean, remediation: boolean, breakdown: unknown) {
    return this.rpc<{ assessment_id: string; locked: boolean }>('lab_ws_submit', { p_workspace: workspace, p_scenario: scenario, p_mode: mode, p_score: score, p_passed: passed, p_remediation: remediation, p_breakdown: breakdown });
  }
  assessments(workspace: string | null = null) { return this.rpc<{ assessments: AssessmentRow[] }>('lab_ws_assessments', { p_workspace: workspace }); }
  /** Asks the lab-grade Edge Function to grade the saved records of this workspace. The browser's score is sent only for comparison. */
  async grade(workspace: string | null, runId: string | null, clientScore: number): Promise<WsResult<ServerGrade>> {
    let res: Response;
    try {
      res = await fetch(`${this.url}/functions/v1/lab-grade`, {
        method: 'POST',
        headers: { apikey: this.key, Authorization: `Bearer ${this.token() ?? ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspace_id: workspace, run_id: /^[0-9a-f-]{36}$/i.test(runId ?? '') ? runId : null, client_score: clientScore }),
      });
    } catch {
      return { ok: false, error: { reason: 'network', message: 'You appear to be offline. Your work is saved; submit again when you are back online.' } };
    }
    try { return (await res.json()) as WsResult<ServerGrade>; } catch { return { ok: false, error: { reason: 'server', message: 'The grading server did not answer. Your work is saved; try again.' } }; }
  }
  /** administrators only (the server refuses everyone else) */
  adminReview(limit = 50) { return this.rpc<{ assessments: (AssessmentRow & { owner_id: string; seed: string | null })[]; workspaces: (WorkspaceInfo & { owner_id: string })[] }>('lab_admin_ws_review', { p_limit: limit }); }
}
