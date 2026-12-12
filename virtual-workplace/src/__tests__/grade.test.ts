/** Server-side grading module: same result as the browser, and tamper-evident ground truth. */
import { WorkplaceStore, type Rec } from '../workplace/store';
import { LocalBackend } from '../workplace/local';
import { buildSeed, SEED_VERSION } from '../workplace/seed';
import type { Doc } from '../workplace/model';
import { SimEngine } from '../sim/engine';
import { gradeWorkspace } from '../sim/grade';
import type { Persona } from '../sim/types';
import { answerAll, buildCampaign, prepareData } from './simScenario';
import { WB_ALONG } from '../learn/exercises';

function memStorage() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; }
async function open(key: string) {
  const ws = new WorkplaceStore(new LocalBackend(key, memStorage()), () => buildSeed(), SEED_VERSION);
  await ws.load(); const engine = new SimEngine(ws); engine.attach(); engine.syncClock(); return { ws, engine };
}
async function serverView(ws: WorkplaceStore) {
  const boot = await ws.backend.bootstrap([], SEED_VERSION, ws.workspace.id);
  if (!boot.ok) throw new Error('bootstrap');
  return { records: boot.records, activity: boot.activity, workspace: { id: ws.workspace.id, seed: ws.workspace.seed ?? null, scenario_key: ws.workspace.scenario_key ?? null, type: ws.workspace.type } };
}

describe('server grading (src/sim/grade.ts)', () => {
  it('grades the saved records to the same result as the browser, with the ground truth regenerated from the seed', async () => {
    const { ws, engine } = await open('g1');
    await engine.start('sa.outbound_campaign', { mode: 'assessment', seed: 'grade-1' });
    await prepareData(engine);
    const ids = await buildCampaign(engine); await engine.launch(ids.campId);
    for (let i = 0; i < 6; i++) { await engine.advance(engine.businessDaysMs(1), '+1'); await answerAll(engine); }
    await ws.save([ws.draft<Doc>('documents', 'doc', { title: 'Campaign performance report', html: '', text: 'x'.repeat(200), folder_id: null, versions: [] })]);
    const browser = engine.assess()!;
    const g = gradeWorkspace({ ...(await serverView(ws)), realNow: new Date().toISOString() });
    expect(g.ok).toBe(true);
    expect(g.integrity.seed_checked).toBe(true);
    expect(g.integrity.mismatches).toEqual([]);
    expect(g.result!.score).toBe(browser.score);
    expect(g.result!.categories.map((c) => c.score)).toEqual(browser.categories.map((c) => c.score));
    expect(g.mode).toBe('assessment');
  }, 60000);

  it('a student who edits the hidden data cannot pass: the server uses its own copy and reports the change', async () => {
    const { ws, engine } = await open('g2');
    await engine.start(WB_ALONG.key, { mode: 'assessment', seed: 'grade-2' });
    // forge: mark every dead mailbox as valid and clear opt-outs, so cleaning looks unnecessary
    const forged = ws.list<Persona>('persona').filter((p) => p.data.mailbox === 'invalid' || p.data.do_not_contact).map((p) => ws.patch(p as Rec<Persona>, { mailbox: 'valid', do_not_contact: false }));
    expect(forged.length).toBeGreaterThan(0);
    await ws.save(forged);
    const g = gradeWorkspace({ ...(await serverView(ws)), realNow: new Date().toISOString() });
    expect(g.integrity.mismatches.length).toBe(forged.length);
    expect(g.result!.passed).toBe(false);
    expect(g.result!.violations.join(' ')).toMatch(/Integrity check failed/);
  });

  it('the committed server bundle (functions/lab-grade/grader.js) grades exactly like the source', async () => {
    const { ws, engine } = await open('g3');
    await engine.start(WB_ALONG.key, { mode: 'assessment', seed: 'grade-3' });
    const input = { ...(await serverView(ws)), realNow: '2026-12-12T12:00:00.000Z' };
    // @ts-ignore generated JavaScript, no type declarations
    const bundle = await import('../../../lab-platform/supabase/functions/lab-grade/grader.js');
    const a = gradeWorkspace(input); const b = bundle.gradeWorkspace(input);
    expect(b.grader).toBe(a.grader);
    expect(JSON.stringify(b.result)).toBe(JSON.stringify(a.result));
    expect(b.integrity).toEqual(a.integrity);
  });

  it('formal submissions go to the server grader, never to the browser-score RPC; offline they are practice only', async () => {
    const { ws, engine } = await open('g4');
    await engine.start(WB_ALONG.key, { mode: 'assessment', seed: 'grade-4' });
    const calls: string[] = [];
    const be = ws.backend as unknown as Record<string, unknown>;
    const submit = be.submit as (...a: unknown[]) => unknown;
    be.submit = (...a: unknown[]) => { calls.push('submit'); return submit.apply(ws.backend, a); };
    be.grade = async (_w: string | null, runId: string | null, clientScore: number) => { calls.push(`grade:${!!runId}:${clientScore}`); return { ok: true, assessment_id: 'x', locked: false, graded_by: 'server', grader: 't', score: 42, passed: false, remediation: false, integrity_ok: true, client_score: clientScore }; };
    const r = await engine.submit();
    expect(calls).toEqual([expect.stringMatching(/^grade:true:\d+$/)]);
    expect(r && 'result' in r && r.result?.score).toBe(42);
    expect(r && 'gradedBy' in r && r.gradedBy).toBe('server');
    delete be.grade;
    const { engine: e2 } = await open('g5');
    await e2.start(WB_ALONG.key, { mode: 'assessment', seed: 'grade-5' });
    const r2 = await e2.submit();
    expect(r2 && 'gradedBy' in r2 && r2.gradedBy).toBe('client');
    const rows = await e2.ws.backend.assessments(null);
    expect(rows.ok && rows.assessments[0].graded_by).toBe('client');
  });
});
