/**
 * Offline backend for the downloadable demonstration build: the same contract as the server RPCs,
 * stored in this browser's localStorage so work survives a refresh. Synthetic data only.
 * Access mirrors the server: every implemented app is open (offline builds use unrestricted
 * demonstration access, as Joy allowed), unimplemented apps are refused.
 *
 * Workspaces: the programme workspace keeps the original key (so earlier offline work is kept); each
 * other workspace, its snapshots and the workspace list have their own keys.
 */
import type { Activity, ActivityIn, AppDecision, AssessmentRow, Boot, Change, HistoryRow, Rec, SeedRec, SnapshotInfo, WorkplaceBackend, WorkspaceInfo, WorkspaceType, WsResult, ScenarioResult } from './store';
import { PROGRAMME_WS } from './store';
import { evaluateScenario } from './scenario';

export const IMPLEMENTED: Record<string, boolean> = { crm: true, mail: true, calendar: true, documents: true, drive: true, projects: true, workplace: true, sheets: false, chat: false, forms: false, helpdesk: false };
const LIMITS = { records: 5000, bytes: 25 * 1024 * 1024 };
const MAX_SNAPSHOTS = 8;

interface Stored { seed_version: number; records: Rec[]; activity: Activity[]; history?: Record<string, HistoryRow[]> }
interface Registry { active: string | null; workspaces: WorkspaceInfo[]; assessments: AssessmentRow[] }
interface Snap { info: SnapshotInfo; records: Rec[] }

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const fail = <T,>(reason: string, message: string): WsResult<T> => ({ ok: false, error: { reason, message } });

export class LocalBackend implements WorkplaceBackend {
  readonly kind = 'local' as const;
  private mem = new Map<string, string>();
  constructor(private key = 'jovlis.workplace.v1', private storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null) {}

  // ---------------------------------------------------------------- storage helpers
  private get<T>(k: string, fallback: T): T {
    try { const raw = this.storage ? this.storage.getItem(k) : this.mem.get(k) ?? null; return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
  }
  private put(k: string, v: unknown): boolean {
    const s = JSON.stringify(v);
    try { if (this.storage) this.storage.setItem(k, s); else this.mem.set(k, s); return true; } catch { return false; }
  }
  private wsKey(ws: string | null | undefined) { return ws ? `${this.key}:ws:${ws}` : this.key; }
  private snapKey(ws: string | null | undefined) { return `${this.key}:snap:${ws ?? 'programme'}`; }
  private regKey() { return `${this.key}:workspaces`; }
  private reg(): Registry { return this.get<Registry>(this.regKey(), { active: null, workspaces: [], assessments: [] }); }
  private read(ws?: string | null): Stored { return this.get<Stored>(this.wsKey(ws), { seed_version: 0, records: [], activity: [] }); }
  private write(s: Stored, ws?: string | null): WsResult<Record<string, never>> {
    return this.put(this.wsKey(ws), s) ? ({ ok: true } as WsResult<Record<string, never>>) : fail('storage_limit', 'This browser has no room left for the offline workspace. Delete some files, archive a workspace or reset an exercise.');
  }
  private info(ws: string | null | undefined): WorkspaceInfo | null {
    if (!ws) return PROGRAMME_WS;
    return this.reg().workspaces.find((w) => w.id === ws && w.status !== 'archived') ?? null;
  }
  /** a record id that belongs to another workspace (the server refuses these the same way) */
  private idElsewhere(id: string, ws: string | null) {
    const others = [null, ...this.reg().workspaces.map((w) => w.id)].filter((w) => w !== ws);
    return others.some((w) => this.read(w).records.some((r) => r.id === id));
  }
  private apps(): Record<string, AppDecision> {
    return Object.fromEntries(Object.entries(IMPLEMENTED).map(([k, v]) => [k, v ? { allowed: true, unlocked_by: 'offline_demo' } : { allowed: false, reason: 'not_available' }]));
  }
  private usage(s: Stored) { const live = s.records.filter((r) => !r.deleted); return { records: live.length, bytes: live.reduce((n, r) => n + JSON.stringify(r.data).length, 0) }; }
  private act(s: Stored, a: ActivityIn[]) {
    const now = new Date().toISOString();
    s.activity = [...a.slice(0, 50).map((x, i) => ({ id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`, app: x.app, type: x.type, record_id: x.record_id ?? null, summary: x.summary ?? null, payload: x.payload ?? {}, at: now })).reverse(), ...s.activity].slice(0, 1000);
  }

  // ---------------------------------------------------------------- records
  async bootstrap(seed: SeedRec[], seedVersion: number, workspace: string | null = null, useLast = false): Promise<WsResult<Boot & { workspace: WorkspaceInfo }>> {
    const reg = this.reg();
    let wsId = workspace ?? (useLast ? reg.active : null);
    if (wsId && !this.info(wsId)) wsId = null;
    reg.active = wsId; this.put(this.regKey(), reg);
    const s = this.read(wsId);
    if (!wsId && seedVersion > s.seed_version) {
      const now = new Date().toISOString();
      const have = new Set(s.records.filter((r) => r.seed_key).map((r) => r.seed_key));
      for (const x of seed) if (!have.has(x.seed_key) && IMPLEMENTED[x.app]) s.records.push({ id: x.id, app: x.app, kind: x.kind, seed_key: x.seed_key, data: x.data as Record<string, unknown>, version: 1, created_at: now, updated_at: now });
      s.seed_version = seedVersion;
      this.act(s, [{ app: 'workplace', type: 'workplace.seeded', summary: 'Synthetic company records loaded' }]);
      const w = this.write(s, wsId); if (!w.ok) return w;
    }
    const all = [this.read(null), ...reg.workspaces.filter((w) => w.status !== 'archived').map((w) => this.read(w.id))];
    const usage = all.reduce((u, x) => { const k = this.usage(x); return { records: u.records + k.records, bytes: u.bytes + k.bytes }; }, { records: 0, bytes: 0 });
    return { ok: true, workspace: this.info(wsId)!, records: s.records.filter((r) => !r.deleted), activity: s.activity.slice(0, 300), apps: this.apps(), seed_version: wsId ? 0 : s.seed_version, usage, limits: LIMITS };
  }

  async save(changes: Change[], activity: ActivityIn[], workspace: string | null = null): Promise<WsResult<{ records: Rec[] }>> {
    const info = this.info(workspace);
    if (!info) return fail('workspace_not_found', 'That workspace does not exist.');
    if (info.locked) return fail('workspace_locked', 'This assessment has been submitted, so its workspace is read-only.');
    if (changes.length > 200) return fail('invalid_request', 'Too many changes at once.');
    const s = this.read(workspace);
    const next: Rec[] = s.records.map((r) => ({ ...r }));
    const byId = new Map(next.map((r) => [r.id, r]));
    const hist = { ...(s.history ?? {}) };
    const out: Rec[] = [];
    const now = new Date().toISOString();
    for (const c of changes) {
      if (!IMPLEMENTED[c.app]) return fail('not_available', 'This application is not available yet.');
      const prev = c.id ? byId.get(c.id) : undefined;
      if (prev) {
        if (prev.app !== c.app || prev.kind !== c.kind) return fail('not_found', 'That item no longer exists.');
        if (c.expected_version !== undefined && c.expected_version !== prev.version && prev.version !== 0) return fail('version_conflict', 'This item was changed somewhere else. Reload to see the latest version.');
        hist[prev.id] = [{ version: prev.version, data: prev.data, deleted: !!prev.deleted, changed_at: now }, ...(hist[prev.id] ?? [])].slice(0, 10);
        if (c.data !== undefined) prev.data = c.data as Record<string, unknown>;
        if (c.deleted !== undefined) prev.deleted = !!c.deleted;
        prev.version += 1; prev.updated_at = now;
        out.push({ ...prev });
      } else {
        if (c.id && this.idElsewhere(c.id, workspace)) return fail('not_found', 'That item no longer exists.');
        const r: Rec = { id: c.id ?? newId(), app: c.app, kind: c.kind, seed_key: null, data: (c.data ?? {}) as Record<string, unknown>, version: 1, created_at: now, updated_at: now, deleted: !!c.deleted };
        next.push(r); byId.set(r.id, r); out.push({ ...r });
      }
    }
    const candidate: Stored = { ...s, records: next, history: hist };
    const u = this.usage(candidate);
    if (u.records > LIMITS.records || u.bytes > LIMITS.bytes) return fail('storage_limit', 'Your practice workspace is full. Delete some files or reset an exercise.');
    this.act(candidate, activity);
    const w = this.write(candidate, workspace);
    if (!w.ok) { delete candidate.history; const w2 = this.write(candidate, workspace); if (!w2.ok) return w2; }
    return { ok: true, records: out };
  }

  async log(activity: ActivityIn[], workspace: string | null = null): Promise<WsResult<Record<string, never>>> { const s = this.read(workspace); this.act(s, activity); return this.write(s, workspace); }

  async reset(app?: string | null, workspace: string | null = null): Promise<WsResult<{ records_reset: number }>> {
    const info = this.info(workspace);
    if (!info) return fail('workspace_not_found', 'That workspace does not exist.');
    if (info.locked) return fail('workspace_locked', 'This assessment has been submitted, so its workspace is read-only.');
    await this.snapshot(workspace, `Before reset ${new Date().toLocaleString('en-GB')}`, 'before_restore');
    const s = this.read(workspace);
    let n = 0;
    for (const r of s.records) if (!r.deleted && (!app || r.app === app)) { r.deleted = true; n++; }
    s.records = s.records.filter((r) => !r.deleted);
    if (!workspace) s.seed_version = 0;
    this.act(s, [{ app: (app ?? 'workplace') as ActivityIn['app'], type: 'workplace.reset', summary: 'Practice workspace reset', payload: { records: n } }]);
    const w = this.write(s, workspace); if (!w.ok) return w;
    return { ok: true, records_reset: n };
  }

  async scenarioCheck(): Promise<WsResult<ScenarioResult>> {
    const s = this.read(null);
    return { ok: true, ...evaluateScenario(s.records, s.activity) };
  }

  // ---------------------------------------------------------------- workspaces
  async workspaces(): Promise<WsResult<{ workspaces: WorkspaceInfo[]; active: string | null }>> {
    const reg = this.reg();
    const list = [PROGRAMME_WS, ...reg.workspaces.filter((w) => w.status !== 'archived')].map((w) => ({ ...w, records: this.read(w.id).records.filter((r) => !r.deleted).length, snapshots: this.get<Snap[]>(this.snapKey(w.id), []).length }));
    return { ok: true, workspaces: list, active: reg.active };
  }
  async createWorkspace(type: Exclude<WorkspaceType, 'programme'>, title: string, o: { programme?: string; scenario_key?: string; seed?: string; parent?: string | null } = {}): Promise<WsResult<{ workspace: WorkspaceInfo }>> {
    const reg = this.reg();
    if (reg.workspaces.filter((w) => w.status !== 'archived').length >= 30) return fail('limit', 'You have reached the maximum number of practice workspaces. Archive one first.');
    const w: WorkspaceInfo = { id: newId(), type, title: title.slice(0, 120) || 'Practice workspace', programme: o.programme ?? null, scenario_key: o.scenario_key ?? null, seed: o.seed ?? null, parent_id: o.parent ?? null, status: 'active', locked: false, created_at: new Date().toISOString() };
    reg.workspaces.push(w); this.put(this.regKey(), reg);
    const s: Stored = { seed_version: 0, records: [], activity: [] };
    this.act(s, [{ app: 'workplace', type: 'workspace.created', summary: `Workspace "${w.title}" created`, payload: { type, scenario: o.scenario_key ?? null, seed: o.seed ?? null } }]);
    this.write(s, w.id);
    return { ok: true, workspace: w };
  }
  async archiveWorkspace(id: string): Promise<WsResult<Record<string, never>>> {
    const reg = this.reg(); const w = reg.workspaces.find((x) => x.id === id);
    if (!w) return fail('workspace_not_found', 'That workspace does not exist.');
    w.status = 'archived'; if (reg.active === id) reg.active = null; this.put(this.regKey(), reg);
    return { ok: true } as WsResult<Record<string, never>>;
  }

  // ---------------------------------------------------------------- snapshots
  async snapshot(workspace: string | null, label: string, kind = 'manual'): Promise<WsResult<{ snapshot_id: string; records: number }>> {
    if (!this.info(workspace)) return fail('workspace_not_found', 'That workspace does not exist.');
    const list = this.get<Snap[]>(this.snapKey(workspace), []);
    const s = this.read(workspace);
    const snap: Snap = { info: { id: newId(), label: label.slice(0, 120) || 'Snapshot', kind, records: s.records.length, created_at: new Date().toISOString() }, records: s.records };
    const next = [snap, ...list].slice(0, MAX_SNAPSHOTS);
    if (!this.put(this.snapKey(workspace), next)) { if (!this.put(this.snapKey(workspace), [snap])) return fail('storage_limit', 'Not enough browser storage for another snapshot.'); }
    this.act(s, [{ app: 'workplace', type: 'workspace.snapshot', summary: `Snapshot taken (${snap.info.records} records)`, payload: { snapshot_id: snap.info.id, kind } }]); this.write(s, workspace);
    return { ok: true, snapshot_id: snap.info.id, records: snap.info.records };
  }
  async snapshots(workspace: string | null): Promise<WsResult<{ snapshots: SnapshotInfo[] }>> { return { ok: true, snapshots: this.get<Snap[]>(this.snapKey(workspace), []).map((x) => x.info) }; }
  private findSnap(id: string): { ws: string | null; snap: Snap } | null {
    for (const w of [null, ...this.reg().workspaces.map((x) => x.id)]) { const s = this.get<Snap[]>(this.snapKey(w), []).find((x) => x.info.id === id); if (s) return { ws: w, snap: s }; }
    return null;
  }
  async restore(snapshot: string): Promise<WsResult<{ records: number; hidden: number }>> {
    const f = this.findSnap(snapshot); if (!f) return fail('not_found', 'That snapshot does not exist.');
    const info = this.info(f.ws); if (!info) return fail('workspace_not_found', 'That workspace does not exist.');
    if (info.locked) return fail('workspace_locked', 'This assessment has been submitted, so its workspace is read-only.');
    await this.snapshot(f.ws, `Before restoring "${f.snap.info.label}"`, 'before_restore');
    const s = this.read(f.ws);
    const keep = new Set(f.snap.records.map((r) => r.id));
    const hidden = s.records.filter((r) => !keep.has(r.id)).length;
    s.records = f.snap.records.map((r) => ({ ...r, version: (s.records.find((x) => x.id === r.id)?.version ?? r.version) + 1, updated_at: new Date().toISOString() }));
    this.act(s, [{ app: 'workplace', type: 'workspace.restored', summary: `Workspace restored to "${f.snap.info.label}"`, payload: { snapshot_id: snapshot, hidden } }]);
    const w = this.write(s, f.ws); if (!w.ok) return w;
    return { ok: true, records: s.records.length, hidden };
  }
  async branch(snapshot: string, title: string, type: 'task' | 'assessment' = 'task'): Promise<WsResult<{ workspace: WorkspaceInfo; records: number }>> {
    const f = this.findSnap(snapshot); if (!f) return fail('not_found', 'That snapshot does not exist.');
    const src = this.info(f.ws)!;
    const c = await this.createWorkspace(type, title || `Branch of ${f.snap.info.label}`, { programme: src.programme ?? undefined, scenario_key: src.scenario_key ?? undefined, seed: src.seed ?? undefined, parent: src.id });
    if (!c.ok) return c;
    const map = new Map(f.snap.records.map((r) => [r.id, newId()]));
    const re = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
    const now = new Date().toISOString();
    const s = this.read(c.workspace.id);
    s.records = f.snap.records.map((r) => ({ ...r, id: map.get(r.id)!, version: 1, created_at: now, updated_at: now, data: JSON.parse(JSON.stringify(r.data).replace(re, (m) => map.get(m) ?? m)) }));
    this.act(s, [{ app: 'workplace', type: 'workspace.branched', summary: `Branched from "${f.snap.info.label}"`, payload: { snapshot_id: snapshot } }]);
    const w = this.write(s, c.workspace.id); if (!w.ok) return w;
    return { ok: true, workspace: c.workspace, records: s.records.length };
  }
  async history(record: string): Promise<WsResult<{ history: HistoryRow[] }>> {
    for (const w of [null, ...this.reg().workspaces.map((x) => x.id)]) { const h = this.read(w).history?.[record]; if (h) return { ok: true, history: h }; }
    return { ok: true, history: [] };
  }

  // ---------------------------------------------------------------- assessment results
  async submit(workspace: string | null, scenario: string, mode: string, score: number, passed: boolean, remediation: boolean, breakdown: unknown): Promise<WsResult<{ assessment_id: string; locked: boolean }>> {
    const reg = this.reg();
    const info = this.info(workspace); if (!info) return fail('workspace_not_found', 'That workspace does not exist.');
    if (info.locked) return fail('workspace_locked', 'This assessment has been submitted, so its workspace is read-only.');
    const row: AssessmentRow = { id: newId(), workspace_id: workspace, scenario_key: scenario, mode, score: Math.max(0, Math.min(100, Math.round(score))), passed, remediation, breakdown: breakdown as Record<string, unknown>, submitted_at: new Date().toISOString(), graded_by: 'client', client_score: Math.max(0, Math.min(100, Math.round(score))) };
    reg.assessments = [row, ...reg.assessments].slice(0, 100);
    const w = reg.workspaces.find((x) => x.id === workspace);
    if (w && w.type === 'assessment') { w.locked = true; w.status = 'submitted'; }
    this.put(this.regKey(), reg);
    await this.log([{ app: 'workplace', type: 'assessment.submitted', summary: `Scenario assessed: ${row.score}/100`, payload: { assessment_id: row.id, remediation } }], workspace);
    return { ok: true, assessment_id: row.id, locked: !!w && w.type === 'assessment' };
  }
  async assessments(workspace: string | null = null): Promise<WsResult<{ assessments: AssessmentRow[] }>> {
    return { ok: true, assessments: this.reg().assessments.filter((a) => !workspace || a.workspace_id === workspace) };
  }
}
