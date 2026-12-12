/**
 * Offline backend for the downloadable demonstration build: the same contract as the server RPCs,
 * stored in this browser's localStorage so work survives a refresh. Synthetic data only.
 * Access mirrors the server: every implemented app is open (offline builds use unrestricted
 * demonstration access, as Joy allowed), unimplemented apps are refused.
 *
 * Workspaces: the programme workspace keeps the original key (so earlier offline work is kept); each
 * other workspace, its snapshots and the workspace list have their own keys.
 */
import type { Activity, ActivityIn, AppDecision, AssessmentRow, Boot, Change, DatasetEntry, DatasetInstance, EnvAccess, EnvKey, HistoryRow, ImportCheck, Rec, SafetyEvent, SeedRec, SnapshotInfo, WorkplaceBackend, WorkspaceInfo, WorkspaceType, WsResult, ScenarioResult } from './store';
import { explain, scanData, type Allow } from '../safety/guard';
import { approvedInstance, sha256 } from '../safety/dataset';
import { ENVIRONMENTS } from '../safety/environments';
import { PROGRAMME_WS } from './store';
import { evaluateScenario } from './scenario';

export const IMPLEMENTED: Record<string, boolean> = { crm: true, mail: true, calendar: true, documents: true, drive: true, projects: true, workplace: true, vault: true, sheets: false, chat: false, forms: false, helpdesk: false };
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
    const blocked = this.guard(workspace, changes.filter((c) => c.data !== undefined).map((c) => ({ channel: channelOf(c.app, c.kind), app: c.app, data: c.data, kind: c.kind })),
      activity.length ? { channel: 'activity', app: null, data: activity.map((a) => ({ summary: a.summary, payload: a.payload })) } : null);
    if (blocked) return blocked;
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
  async createWorkspace(type: Exclude<WorkspaceType, 'programme'>, title: string, o: { programme?: string; scenario_key?: string; seed?: string; parent?: string | null; environment?: EnvKey } = {}): Promise<WsResult<{ workspace: WorkspaceInfo }>> {
    const reg = this.reg();
    const env: EnvKey = type === 'assessment' ? 'assessment' : o.environment ?? 'simulation';
    if (o.environment && (o.environment === 'assessment') !== (type === 'assessment')) return fail('environment_refused', 'Assessments run only in the Assessment Centre, and the Assessment Centre runs only assessments.');
    if (env === 'project') return fail('environment_refused', 'Project Lab is planned and not open yet.');
    if (reg.workspaces.filter((w) => w.status !== 'archived').length >= 30) return fail('limit', 'You have reached the maximum number of practice workspaces. Archive one first.');
    const w: WorkspaceInfo = { id: newId(), type, environment: env, title: title.slice(0, 120) || 'Practice workspace', programme: o.programme ?? null, scenario_key: o.scenario_key ?? null, seed: o.seed ?? null, parent_id: o.parent ?? null, status: 'active', locked: false, created_at: new Date().toISOString() };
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

  // ---------------------------------------------------------------- Phase 1 safety (offline mirror of the server rules)
  private safetyKey() { return `${this.key}:safety`; }
  private datasetsKey() { return `${this.key}:datasets`; }
  private instances(): Record<string, DatasetInstance & { phone_keys: string[]; emails: string[] }> { return this.get(this.datasetsKey(), {}); }
  private guard(workspace: string | null, items: { channel: string; app: string | null; data: unknown; kind?: string }[], extra: { channel: string; app: string | null; data: unknown } | null): WsResult<never> | null {
    const inst = workspace ? this.instances()[workspace] : undefined;
    const allow: Allow = { phoneKeys: new Set(inst?.phone_keys ?? []) };
    for (const it of extra ? [...items, extra] : items) {
      const r = scanData(it.data, allow);
      if (!r.blocked) continue;
      const kinds = [...new Set(r.findings.map((f) => f.kind))];
      const ev: SafetyEvent = { id: newId(), workspace_id: workspace, workspace: this.info(workspace)?.title ?? null, environment: this.info(workspace)?.environment ?? null, channel: it.channel, app: it.app, kinds,
        rules: [...new Set(r.findings.map((f) => f.rule))], redacted_preview: r.redacted, context: { kind: 'kind' in it ? it.kind : undefined }, status: 'open', created_at: new Date().toISOString(), email: 'offline demonstration student' };
      this.put(this.safetyKey(), [ev, ...this.get<SafetyEvent[]>(this.safetyKey(), [])].slice(0, 200));
      return { ok: false, error: { reason: 'blocked_contact', message: explain(r.findings), safety_event_id: ev.id } as { reason: string; message: string } };
    }
    return null;
  }
  async envAccess(): Promise<WsResult<EnvAccess>> {
    return { ok: true, admin: false, environments: ENVIRONMENTS.map((e) => ({ ...e, allowed: e.status === 'active', reason: e.status === 'planned' ? 'planned' : 'offline_demo' })), scenarios: {} };
  }
  async issueDataset(workspace: string): Promise<WsResult<{ instance: DatasetInstance | null }>> {
    const w = this.info(workspace);
    if (!w?.scenario_key || !w.seed) return { ok: true, instance: null };
    const a = approvedInstance(w.scenario_key, w.seed);
    if (!a) return { ok: true, instance: null };
    const inst = { id: newId(), dataset: a.dataset_key, title: 'Approved scenario dataset', company: 'Lumenstack', version: 1, fingerprint: await sha256(a.canonical), rows: a.rows - 1,
      permitted_transformations: ['clean', 'merge_duplicates', 'format', 'validate', 'segment', 'tag', 'enrich_from_fictional_directory', 'export_within_lab'], issued_at: new Date().toISOString(), imports: [], phone_keys: a.phone_keys, emails: a.emails };
    this.put(this.datasetsKey(), { ...this.instances(), [workspace]: inst });
    const { phone_keys: _p, emails: _e, ...pub } = inst;
    return { ok: true, instance: pub };
  }
  async datasetInstance(workspace: string): Promise<WsResult<{ instance: DatasetInstance | null }>> {
    const i = this.instances()[workspace];
    if (!i) return { ok: true, instance: null };
    const { phone_keys: _p, emails: _e, ...pub } = i;
    return { ok: true, instance: pub };
  }
  async datasetImport(workspace: string | null, file: string, fingerprint: string, emails: string[], phoneKeys: string[]): Promise<WsResult<ImportCheck>> {
    const all = this.instances(); const i = workspace ? all[workspace] : undefined;
    const rows = emails.length;
    const ok = i ? emails.filter((e) => i.emails.includes(e.toLowerCase())).length : emails.filter((e) => /(\.|@)(example|test|invalid)$/i.test(e)).length;
    const phonesOk = !i || phoneKeys.every((k) => i.phone_keys.includes(k));
    const matched: ImportCheck['matched'] = !i ? 'no_dataset' : fingerprint === i.fingerprint || (ok === rows && phonesOk && rows === i.emails.length) ? 'approved' : ok === rows && phonesOk ? 'approved_subset' : 'partly_unapproved';
    if (i && workspace) { i.imports = [{ file, rows, matched, at: new Date().toISOString() }, ...(i.imports ?? [])].slice(0, 50); this.put(this.datasetsKey(), all); }
    return { ok: true, import_id: newId(), matched, rows, approved_rows: ok, unknown_rows: rows - ok };
  }
  async guardCheck(channel: string, text: string, workspace: string | null, app?: string): Promise<WsResult<Record<string, never>>> {
    return this.guard(workspace, [{ channel, app: app ?? null, data: text }], null) ?? ({ ok: true } as WsResult<Record<string, never>>);
  }
  async mySafetyEvents(): Promise<WsResult<{ events: SafetyEvent[] }>> { return { ok: true, events: this.get<SafetyEvent[]>(this.safetyKey(), []).slice(0, 50) }; }
  async adminSafetyQueue(status: string | null): Promise<WsResult<{ events: SafetyEvent[]; counts: Record<string, number> }>> {
    const all = this.get<SafetyEvent[]>(this.safetyKey(), []);
    const counts: Record<string, number> = {}; all.forEach((e) => { counts[e.status] = (counts[e.status] ?? 0) + 1; });
    return { ok: true, counts, events: all.filter((e) => !status || e.status === status).map((e, i, arr) => ({ ...e, previous_events: arr.length - i - 1 })) };
  }
  async adminSafetyReview(id: string, decision: 'false_positive' | 'confirmed' | 'dismissed' | 'open', note?: string): Promise<WsResult<Record<string, never>>> {
    const all = this.get<SafetyEvent[]>(this.safetyKey(), []); const e = all.find((x) => x.id === id);
    if (!e) return fail('not_found', 'Event not found.');
    e.status = decision; e.review_note = note ?? null; this.put(this.safetyKey(), all);
    return { ok: true } as WsResult<Record<string, never>>;
  }
  async adminDatasets(): Promise<WsResult<{ datasets: DatasetEntry[] }>> {
    const inst = Object.values(this.instances());
    const imports = inst.flatMap((i) => i.imports ?? []);
    return { ok: true, datasets: [{ key: 'sa.outbound_campaign:leads', title: 'Logistics Expo lead list', company: 'Lumenstack', description: 'Generated per workspace from the workspace seed (offline copy of the registry).', version: 1, status: 'approved', programmes: ['SA', 'CR'], min_level: 1,
      permitted_transformations: ['clean', 'merge_duplicates', 'format', 'validate', 'segment', 'tag', 'enrich_from_fictional_directory', 'export_within_lab'], approved_by: 'JOVLIS (synthetic, generated)',
      versions: [{ version: 1, generator: 'lumenstack-leads@2026-12-12.1', records: 150, notes: 'Initial approved version' }], instances: inst.length, imports: imports.length, unapproved_imports: imports.filter((x) => x.matched === 'partly_unapproved').length }] };
  }
}

function channelOf(app: string, kind: string): string {
  return app === 'mail' ? 'internal_email' : app === 'drive' ? 'file_upload' : app === 'documents' ? 'document' : app === 'chat' ? 'team_chat' : app === 'forms' ? 'form'
    : app === 'sheets' ? 'spreadsheet' : app === 'crm' && (kind === 'workflow' || kind === 'wf_exec') ? 'workflow_input' : app === 'crm' ? 'crm_record' : app === 'vault' ? 'credential_vault' : app;
}
