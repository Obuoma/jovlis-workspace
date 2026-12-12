/**
 * Offline backend for the downloadable demonstration build: the same contract as the server RPCs,
 * stored in this browser's localStorage so work survives a refresh. Synthetic data only.
 * Access mirrors the server: every implemented app is open (offline builds use unrestricted
 * demonstration access, as Joy allowed), unimplemented apps are refused.
 */
import type { Activity, ActivityIn, AppDecision, Boot, Change, Rec, SeedRec, WorkplaceBackend, WsResult, ScenarioResult } from './store';
import { evaluateScenario } from './scenario';

export const IMPLEMENTED: Record<string, boolean> = { crm: true, mail: true, calendar: true, documents: true, drive: true, projects: true, workplace: true, sheets: false, chat: false, forms: false, helpdesk: false };
const LIMITS = { records: 5000, bytes: 25 * 1024 * 1024 };

interface Stored { seed_version: number; records: Rec[]; activity: Activity[] }

export class LocalBackend implements WorkplaceBackend {
  readonly kind = 'local' as const;
  private mem: Stored | null = null;
  constructor(private key = 'jovlis.workplace.v1', private storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null) {}

  private read(): Stored {
    // Re-read every time so two tabs on the same browser see each other's saves (and conflicts).
    if (this.storage) { try { this.mem = JSON.parse(this.storage.getItem(this.key) ?? 'null') ?? null; } catch { this.mem = null; } }
    if (!this.mem) this.mem = { seed_version: 0, records: [], activity: [] };
    return this.mem;
  }
  private write(s: Stored): WsResult<Record<string, never>> {
    this.mem = s;
    try { this.storage?.setItem(this.key, JSON.stringify(s)); return { ok: true } as WsResult<Record<string, never>>; }
    catch { return { ok: false, error: { reason: 'storage_limit', message: 'This browser has no room left for the offline workspace. Delete some files or reset an exercise.' } }; }
  }
  private apps(): Record<string, AppDecision> {
    return Object.fromEntries(Object.entries(IMPLEMENTED).map(([k, v]) => [k, v ? { allowed: true, unlocked_by: 'offline_demo' } : { allowed: false, reason: 'not_available' }]));
  }
  private usage(s: Stored) { const live = s.records.filter((r) => !r.deleted); return { records: live.length, bytes: live.reduce((n, r) => n + JSON.stringify(r.data).length, 0) }; }
  private act(s: Stored, a: ActivityIn[]) {
    const now = new Date().toISOString();
    s.activity = [...a.slice(0, 50).map((x, i) => ({ id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`, app: x.app, type: x.type, record_id: x.record_id ?? null, summary: x.summary ?? null, payload: x.payload ?? {}, at: now })).reverse(), ...s.activity].slice(0, 1000);
  }

  async bootstrap(seed: SeedRec[], seedVersion: number): Promise<WsResult<Boot>> {
    const s = this.read();
    if (seedVersion > s.seed_version) {
      const now = new Date().toISOString();
      const have = new Set(s.records.filter((r) => r.seed_key).map((r) => r.seed_key));
      for (const x of seed) if (!have.has(x.seed_key) && IMPLEMENTED[x.app]) s.records.push({ id: x.id, app: x.app, kind: x.kind, seed_key: x.seed_key, data: x.data as Record<string, unknown>, version: 1, created_at: now, updated_at: now });
      s.seed_version = seedVersion;
      this.act(s, [{ app: 'workplace', type: 'workplace.seeded', summary: 'Synthetic company records loaded' }]);
      const w = this.write(s); if (!w.ok) return w;
    }
    return { ok: true, records: s.records.filter((r) => !r.deleted), activity: s.activity.slice(0, 200), apps: this.apps(), seed_version: s.seed_version, usage: this.usage(s), limits: LIMITS };
  }

  async save(changes: Change[], activity: ActivityIn[]): Promise<WsResult<{ records: Rec[] }>> {
    const s = this.read();
    const next: Rec[] = s.records.map((r) => ({ ...r }));
    const byId = new Map(next.map((r) => [r.id, r]));
    const out: Rec[] = [];
    const now = new Date().toISOString();
    for (const c of changes) {
      if (!IMPLEMENTED[c.app]) return { ok: false, error: { reason: 'not_available', message: 'This application is not available yet.' } };
      const prev = c.id ? byId.get(c.id) : undefined;
      if (prev) {
        if (c.expected_version !== undefined && c.expected_version !== prev.version && prev.version !== 0) return { ok: false, error: { reason: 'version_conflict', message: 'This item was changed somewhere else. Reload to see the latest version.' } };
        if (c.data !== undefined) prev.data = c.data as Record<string, unknown>;
        if (c.deleted !== undefined) prev.deleted = !!c.deleted;
        prev.version += 1; prev.updated_at = now;
        out.push({ ...prev });
      } else {
        const r: Rec = { id: c.id ?? crypto.randomUUID(), app: c.app, kind: c.kind, seed_key: null, data: (c.data ?? {}) as Record<string, unknown>, version: 1, created_at: now, updated_at: now, deleted: !!c.deleted };
        next.push(r); byId.set(r.id, r); out.push({ ...r });
      }
    }
    const candidate: Stored = { ...s, records: next };
    const u = this.usage(candidate);
    if (u.records > LIMITS.records || u.bytes > LIMITS.bytes) return { ok: false, error: { reason: 'storage_limit', message: 'Your practice workspace is full. Delete some files or reset an exercise.' } };
    this.act(candidate, activity);
    const w = this.write(candidate); if (!w.ok) return w;
    return { ok: true, records: out };
  }

  async log(activity: ActivityIn[]): Promise<WsResult<Record<string, never>>> { const s = this.read(); this.act(s, activity); return this.write(s); }

  async reset(app?: string | null): Promise<WsResult<{ records_reset: number }>> {
    const s = this.read();
    let n = 0;
    for (const r of s.records) if (!r.deleted && (!app || r.app === app)) { r.deleted = true; if (r.seed_key) r.seed_key = `${r.seed_key}:reset:${Date.now()}`; n++; }
    s.records = s.records.filter((r) => !r.deleted); // offline: no audit trail needed, keep storage small
    s.seed_version = 0;
    this.act(s, [{ app: (app ?? 'workplace') as ActivityIn['app'], type: 'workplace.reset', summary: 'Practice workspace reset', payload: { records: n } }]);
    const w = this.write(s); if (!w.ok) return w;
    return { ok: true, records_reset: n };
  }

  async scenarioCheck(): Promise<WsResult<ScenarioResult>> {
    const s = this.read();
    return { ok: true, ...evaluateScenario(s.records, s.activity) };
  }
}
