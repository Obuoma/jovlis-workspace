import { WorkplaceStore, type Rec } from '../workplace/store';
import { LocalBackend } from '../workplace/local';
import { buildSeed, SEED_VERSION } from '../workplace/seed';
import type { Contact, Deal, Doc, Email } from '../workplace/model';
import { SimEngine } from '../sim/engine';
import { generateDataset, issueCounts } from '../sim/world';
import { evaluateBatch } from '../sim/deliverability';
import { lintTemplate, render } from '../sim/template';
import { assessReply } from '../sim/rubric';
import { lintWorkflow } from '../sim/workflow';
import { duplicateGroups } from '../sim/quality';
import { rng } from '../sim/rng';
import type { Campaign, Coaching, Persona, ReplyEval, ScenarioRun, SendingDomain, WfExec, Workflow } from '../sim/types';
import { answerAll, buildCampaign, GOOD_TEMPLATE, personaReplies, prepareData } from './simScenario';

function memStorage() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; }
async function open(storage = memStorage(), key = 'sim') {
  const ws = new WorkplaceStore(new LocalBackend(key, storage), () => buildSeed(), SEED_VERSION);
  await ws.load();
  const engine = new SimEngine(ws); engine.attach(); engine.syncClock();
  return { ws, engine, storage };
}
const stepMap = (e: SimEngine) => Object.fromEntries(e.steps().map((s) => [s.key, s.passed]));
const day = 86400000;

describe('simulation engine building blocks', () => {
  it('generates the same dataset for the same seed, with fixed problem counts', () => {
    const a = generateDataset('seed-1', 150, '2026-12-01T09:00:00Z'); const b = generateDataset('seed-1', 150, '2026-12-01T09:00:00Z'); const c = generateDataset('seed-2', 150, '2026-12-01T09:00:00Z');
    expect(a.csv).toBe(b.csv);
    expect(a.csv).not.toBe(c.csv);
    const k = issueCounts(150);
    for (const d of [a, c]) {
      expect(d.personas.filter((p) => p.do_not_contact)).toHaveLength(k.dnc);
      expect(d.personas.filter((p) => p.mailbox === 'invalid')).toHaveLength(k.deadMailbox);
      expect(d.rows.length - 1).toBe(150 + k.exactDup + k.fuzzyDup);
      expect(d.personas.every((p) => p.true_email.endsWith('.example'))).toBe(true);
    }
  });

  it('renders personalised templates and flags the problems', () => {
    expect(lintTemplate(GOOD_TEMPLATE).filter((i) => i.severity === 'high')).toHaveLength(0);
    const bad = lintTemplate({ name: 'x', purpose: 'outreach', format: 'plain', ab_split: false, variants: [{ key: 'A', subject: 'URGENT: Re: your account', preview: '', body: 'Hello {first_name}, ACT NOW click here [link]' }] }).map((i) => i.key);
    expect(bad).toEqual(expect.arrayContaining(['broken_variable', 'no_unsubscribe', 'misleading_subject', 'pushy_language', 'broken_link']));
    const r = render(GOOD_TEMPLATE.variants[0], { contact: { first: '', last: 'Eze', email: 'x@y.example', tags: [], stage: 'lead', custom: { Industry: 'Logistics' } } as unknown as Contact, company: { name: 'Swift Freight' } });
    expect(r.body).toMatch(/^Hi there,/); expect(r.subject).toContain('Swift Freight'); expect(r.missing).toHaveLength(0);
  });

  it('models deliverability: unauthenticated high volume to a dirty list is restricted', () => {
    const recips = Array.from({ length: 300 }, (_, i) => ({ contact_id: `c${i}`, email: `p${i}@x.example`, truth: (i % 6 === 0 ? 'invalid' : 'valid') as 'invalid' | 'valid', suppressed: i % 25 === 0, fit: 0.3 }));
    const bad = evaluateBatch({ seed: 's', now: '2026-12-01T09:00:00Z', domain: { domain: 'x.example', registered_at: '2026-11-30T00:00:00Z', records: [], reputation: 60, history: [], restricted: false, restricted_reason: null, restricted_at: null }, mailbox: { address: 'a@x.example', domain_id: 'd', created_at: '2026-11-30T00:00:00Z', daily_limit: 500, sent_by_day: {}, reputation: 60, warmup: true }, recipients: recips as never, variantOf: () => 'A', step: 's1', content: { highIssues: 3, mediumIssues: 2, personalised: false, relevance: 0, hasUnsubscribe: false, variantOf: () => 'A' } } as never);
    expect(bad.restrict).toBeTruthy();
    expect(bad.reputationDelta).toBeLessThan(-10);
    expect(bad.factors.filter((f) => f.severity === 'bad').length).toBeGreaterThanOrEqual(3);
  });

  it('scores replies with a transparent rubric (no AI key)', () => {
    const p = generateDataset('rub', 20, '2026-12-01T09:00:00Z').personas.find((x) => x.mailbox === 'valid')!;
    const crm = { suppressed: false, hasDeal: true, hasMeeting: false, hasTask: true, hasNote: false, referralAdded: false };
    const good = assessReply({ text: `Hi ${p.first},\n\nThat is a fair question on cost. LumenFlow starts at $300 per month for up to 20 vehicles, and we offer a 30-day pilot so you can measure the saving before committing. Would Tuesday at 10:00 your time work for a 20-minute call?\n\nChidi`, subject: 'Re: pricing', persona: p, intent: 'pricing_objection', question: 'pricing', latencyHours: 3, crm, attempt: 1 });
    const poor = assessReply({ text: 'BUY NOW. It is the cheapest. Guaranteed.', subject: 'Re', persona: p, intent: 'pricing_objection', question: 'pricing', latencyHours: 90, crm: { ...crm, hasDeal: false, hasTask: false }, attempt: 1 });
    expect(good.score).toBeGreaterThan(70); expect(poor.score).toBeLessThan(45);
    expect(good.source).toBe('rules');
    expect(poor.improvements.length).toBeGreaterThan(0);
  });

  it('flags unsafe workflows (no suppression check, no branch)', () => {
    const issues = lintWorkflow({ name: 'x', status: 'draft', trigger: { type: 'campaign_enrolled' }, steps: [{ id: '1', type: 'send_email', template_id: 't' }, { id: '2', type: 'send_email', template_id: 't' }] } as Workflow);
    expect(issues.filter((i) => i.severity === 'high').length).toBeGreaterThan(0);
  });

  it('seeded random generator is deterministic', () => {
    expect(rng('a', 'b').next()).toBe(rng('a', 'b').next());
    expect(rng('a', 'b').next()).not.toBe(rng('a', 'c').next());
  });
});

describe('Section 28 CRM & Sales scenario, end to end', () => {
  it('runs all 15 steps, persists across reload, then continues to the next task with the same records', async () => {
    const storage = memStorage();
    const { ws, engine } = await open(storage);
    const programmeContacts = ws.list('contact').length;
    expect(programmeContacts).toBeGreaterThan(0);

    // 1 manager instructions + empty task workspace
    expect((await engine.start('sa.outbound_campaign', { mode: 'guided', seed: 'e2e-seed' })).ok).toBe(true);
    expect(ws.workspace.type).toBe('task');
    expect(ws.list('contact')).toHaveLength(0);
    expect(ws.list<Email>('email').some((e) => /first campaign/i.test(e.data.subject))).toBe(true);
    expect(ws.list<Persona>('persona')).toHaveLength(150);

    // 2-3 import + clean
    const imp = await prepareData(engine);
    expect(imp.created).toBeGreaterThan(140);
    expect(imp.skipped).toBe(issueCounts(150).badSyntax + issueCounts(150).exactDup);
    expect(engine.coaching().some((c) => c.data.key === 'import:dups')).toBe(true);
    expect(duplicateGroups(ws.list<Contact>('contact'))).toHaveLength(0);
    let s = stepMap(engine);
    for (const k of ['brief', 'import', 'fields', 'dedupe', 'verify', 'invalid', 'phones', 'names', 'stages', 'dnc']) expect([k, s[k]]).toEqual([k, true]);

    // 4-6 segment, templates, workflow, domain
    const ids = await buildCampaign(engine, { dailyLimit: 20 });
    s = stepMap(engine);
    for (const k of ['segment', 'template', 'domain', 'workflow']) expect([k, s[k]]).toEqual([k, true]);

    // 7 launch
    const l = await engine.launch(ids.campId);
    expect(l.ok).toBe(true);
    const camp = () => ws.get(ids.campId) as Rec<Campaign>;
    expect(camp().data.status).toBe('running');
    const sentDay1 = camp().data.deliveries.filter((d) => !['throttled', 'blocked_suppressed', 'blocked_invalid'].includes(d.outcome)).length;
    expect(sentDay1).toBeGreaterThan(0); expect(sentDay1).toBeLessThanOrEqual(20);
    expect(camp().data.deliveries.every((d) => !engine.isSuppressed(d.email) || d.outcome === 'blocked_suppressed')).toBe(true);

    // 8-11 responses, individual replies, objections, unsubscribes, meetings
    for (let i = 0; i < 8 && personaReplies(ws).length < 8; i++) { await engine.advance(engine.businessDaysMs(1), '+1 business day'); await answerAll(engine); }
    expect(personaReplies(ws).length).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < 4; i++) { await engine.advance(engine.businessDaysMs(1), '+1 business day'); await answerAll(engine); }
    const intents = new Set(personaReplies(ws).map((e) => (e.data as Email & { sim?: { intent?: string } }).sim!.intent));
    expect(intents.size).toBeGreaterThanOrEqual(3);
    const evals = ws.list<ReplyEval>('reply_eval');
    expect(evals.length).toBeGreaterThanOrEqual(4);
    expect(evals.every((e) => e.data.source === 'rules' && e.data.criteria.length > 5)).toBe(true);

    // persistence across reload in the middle of the scenario
    const snapshot = { contacts: ws.list('contact').length, evals: evals.length, offset: engine.clock()!.data.offset_ms, wsId: ws.workspace.id };
    const again = await open(storage);
    expect(again.ws.workspace.id).toBe(snapshot.wsId);
    expect(again.ws.list('contact').length).toBe(snapshot.contacts);
    expect(again.ws.list('reply_eval').length).toBe(snapshot.evals);
    expect(again.engine.clock()!.data.offset_ms).toBe(snapshot.offset);
    expect(again.engine.steps().map((x) => x.passed)).toEqual(engine.steps().map((x) => x.passed));

    // 12 opportunities: booked meetings move past Qualify
    for (const p of ws.list<Persona>('persona').filter((x) => x.data.state.status === 'meeting_booked')) {
      const c = ws.list<Contact>('contact').find((x) => x.data.email.toLowerCase() === p.data.true_email.toLowerCase());
      for (const d of ws.list<Deal>('deal').filter((x) => x.data.contact_id === c?.id)) await ws.save([ws.patch(d, { stage: 'proposal' })]);
    }
    // 13-14 scores + performance review
    await engine.markScoresViewed();
    await ws.log([{ app: 'crm', type: 'sim.report_viewed', summary: 'Opened campaign performance' }]);
    const c = camp().data;
    await ws.save([ws.draft<Doc>('documents', 'doc', { title: 'Campaign performance report', html: '', text: `Sent ${c.deliveries.length} emails, ${personaReplies(ws).length} replies. Two variants tested; the tracking angle drew more positive replies. Bounces stayed low because the list was verified and invalid addresses excluded. Next: follow up meetings, keep volume within warm-up limits.`, folder_id: null, versions: [] })]);
    await engine.refreshReplyCrm();
    s = stepMap(engine);
    const missing = engine.steps().filter((x) => !x.passed && !['next', 'meetings'].includes(x.key)).map((x) => `${x.key}: ${x.detail}`);
    expect(missing).toEqual([]);
    const res = engine.assess()!;
    expect(res.score).toBeGreaterThanOrEqual(70);
    expect(res.remediation).toBe(false);
    expect(res.categories.map((x) => x.weight)).toEqual([30, 25, 20, 15, 10]);

    // 15 continue to the next task with existing records
    const before = ws.list('contact').length;
    const n = await engine.start('sa.pipeline_followup', { mode: 'guided' });
    expect(n.ok).toBe(true);
    expect(ws.workspace.id).toBe(snapshot.wsId);
    expect(ws.list('contact').length).toBe(before);
    expect(engine.runs().map((r) => r.data.scenario_key)).toEqual(['sa.outbound_campaign', 'sa.pipeline_followup']);
    expect(engine.steps(engine.runs()[0]).find((x) => x.key === 'next')?.passed).toBe(true);
  }, 60000);
});

describe('problem campaign, restriction and recovery exercise', () => {
  it('a badly configured campaign is restricted with explained causes, and recovers only after fixes and time', async () => {
    const { ws, engine } = await open(memStorage(), 'rec');
    expect((await engine.start('cr.deliverability_recovery', { mode: 'guided', seed: 'rec-seed' })).ok).toBe(true);
    const camp = ws.list<Campaign>('campaign').find((c) => c.data.notes === 'problem')!;
    const l = await engine.launch(camp.id);
    expect(l.ok).toBe(true);
    const dom = () => engine.domain()!.data as SendingDomain;
    expect(dom().restricted).toBe(true);
    expect(dom().reputation).toBeLessThan(55);
    const after = ws.get(camp.id) as Rec<Campaign>;
    expect(after.data.status).toBe('restricted');
    const factors = after.data.diagnostics.filter((f) => f.severity === 'bad').map((f) => f.key);
    expect(factors.length).toBeGreaterThanOrEqual(3);
    expect(engine.currentRun()!.data.recovery).toBeTruthy();
    expect(engine.coaching().some((x) => x.data.severity === 'critical')).toBe(true);
    expect(ws.list<Email>('email').some((e) => /Sending restricted/.test(e.data.subject))).toBe(true);
    // sending is blocked while restricted
    expect((await engine.setCampaignStatus(camp.id, 'running'))).toBe(false);

    // review fails before fixes
    expect((await engine.requestReview()).ok).toBe(false);
    // fixes
    await engine.setCampaignStatus(camp.id, 'paused');
    await ws.log([{ app: 'crm', type: 'sim.diagnostics_viewed', summary: 'diagnostics' }]);
    const { requiredRecords } = await import('../sim/deliverability');
    await engine.saveDns(requiredRecords(dom().domain).map(({ type, host, value }) => ({ type, host, value })));
    await engine.verifyContacts(); await engine.bulkContacts('tag_invalid');
    const { suppressOptOuts } = await import('../sim/ops'); await suppressOptOuts(engine);
    const seg = ws.get((ws.get(camp.id) as Rec<Campaign>).data.segment_id!)!;
    const { ICP_SEGMENT } = await import('./simScenario');
    await ws.save([ws.patch(seg as Rec<never>, { ...ICP_SEGMENT, rules: [...ICP_SEGMENT.rules, { field: 'tags', op: 'has_tag', value: 'Spring list' }] } as never)]);
    const tpl = ws.get((ws.get(camp.id) as Rec<Campaign>).data.template_id!)!;
    await ws.save([ws.patch(tpl as Rec<never>, { ...GOOD_TEMPLATE, name: 'Spring (fixed)' } as never)]);
    await engine.setMailboxLimit(15);
    await ws.save([ws.draft<Doc>('documents', 'doc', { title: 'Deliverability incident', html: '', text: 'Root causes: the domain was not authenticated (no SPF, DKIM), unverified list with many bounces, volume far above the new mailbox warm-up limit, poor targeting, no suppression of opted-out contacts, generic content with no unsubscribe.', folder_id: null, versions: [] })]);
    const review1 = await engine.requestReview();
    expect(review1.ok).toBe(false); // reputation has not recovered yet
    expect(review1.problems.join(' ')).toMatch(/Reputation/);
    // time passes with good behaviour: gradual recovery
    let reps: number[] = [];
    for (let i = 0; i < 25 && dom().reputation < 55; i++) { await engine.advance(day, '+1 day'); reps.push(dom().reputation); }
    expect(reps.length).toBeGreaterThan(2); // not instant
    expect(dom().reputation).toBeGreaterThanOrEqual(55);
    const review2 = await engine.requestReview();
    expect(review2).toEqual({ ok: true, problems: [] });
    expect(dom().restricted).toBe(false);
    expect(await engine.setCampaignStatus(camp.id, 'running')).toBe(true);
    await engine.advance(engine.businessDaysMs(1), '+1 business day');
    const steps = stepMap(engine);
    for (const k of ['pause', 'diagnose', 'root_cause', 'domain', 'clean', 'target', 'volume', 'content', 'reputation', 'review']) if (k in steps) expect([k, steps[k]]).toEqual([k, true]);
    reps = [];
  }, 60000);

  it('assessment mode defers coaching until submission, then locks the workspace', async () => {
    const { ws, engine } = await open(memStorage(), 'asm');
    expect((await engine.start('cr.deliverability_recovery', { mode: 'assessment', seed: 'asm' })).ok).toBe(true);
    expect(ws.workspace.type).toBe('assessment');
    const camp = ws.list<Campaign>('campaign').find((c) => c.data.notes === 'problem')!;
    await engine.launch(camp.id);
    expect(engine.coaching().length).toBeGreaterThan(0);
    expect(engine.coaching().every((c) => c.data.deferred)).toBe(true);
    const r = await engine.submit();
    expect(r && 'result' in r && r.result?.remediation).toBe(true); // sending to opted-out people is a compliance violation
    expect(ws.workspace.locked).toBe(true);
    expect(ws.list<Coaching>('coaching').every((c) => !c.data.deferred)).toBe(true);
    expect(ws.list<ScenarioRun>('scenario_run')[0].data.assessment).toBeTruthy();
    // a locked workspace refuses changes
    const c = ws.list<Contact>('contact')[0];
    expect(await ws.save([ws.patch(c, { first: 'Changed' })])).toBe(false);
  }, 30000);
});

describe('workspaces: isolation, snapshots, branches', () => {
  it('keeps task workspaces separate from the programme workspace and from each other', async () => {
    const { ws, engine } = await open(memStorage(), 'iso');
    const progContacts = ws.list<Contact>('contact').map((c) => c.id);
    await engine.start('sa.outbound_campaign', { mode: 'guided', seed: 'a' });
    const wsA = ws.workspace.id;
    await ws.save([ws.draft<Contact>('crm', 'contact', { first: 'Only', last: 'InA', email: 'only.a@x.example', phone: '', title: '', company_id: null, stage: 'lead', tags: [], custom: {}, source: 'manual', owner: 'You' })]);
    await engine.start('cr.deliverability_recovery', { mode: 'guided', seed: 'b' });
    const wsB = ws.workspace.id;
    expect(wsB).not.toBe(wsA);
    expect(ws.list<Contact>('contact').some((c) => c.data.email === 'only.a@x.example')).toBe(false);
    await ws.switchWorkspace(null);
    expect(ws.list<Contact>('contact').map((c) => c.id).sort()).toEqual(progContacts.sort());
    expect(ws.list('persona')).toHaveLength(0);
    await ws.switchWorkspace(wsA);
    expect(ws.list<Contact>('contact').some((c) => c.data.email === 'only.a@x.example')).toBe(true);
    // a record from workspace A cannot be saved into workspace B
    const recA = ws.list<Contact>('contact').find((c) => c.data.email === 'only.a@x.example')!;
    await ws.switchWorkspace(wsB);
    expect(await ws.save([{ id: recA.id, app: 'crm', kind: 'contact', data: { ...recA.data, first: 'Hacked' } }])).toBe(false);
  });

  it('snapshots, restores and branches a workspace', async () => {
    const { ws, engine } = await open(memStorage(), 'snap');
    await engine.start('sa.outbound_campaign', { mode: 'guided', seed: 'snap' });
    const id = ws.workspace.id!;
    const snaps = await ws.backend.snapshots(id);
    expect(snaps.ok && snaps.snapshots.length).toBe(1);
    await prepareData(engine);
    const n = ws.list('contact').length; expect(n).toBeGreaterThan(100);
    const first = snaps.ok ? snaps.snapshots[0].id : '';
    expect((await ws.backend.restore(first)).ok).toBe(true); await ws.load();
    expect(ws.list('contact')).toHaveLength(0);
    const s2 = await ws.backend.snapshot(id, 'empty again', 'manual');
    expect(s2.ok).toBe(true);
    const br = await ws.backend.branch(s2.ok ? s2.snapshot_id : '', 'Branch: try again', 'task');
    expect(br.ok).toBe(true);
    if (br.ok) { await ws.switchWorkspace(br.workspace.id); expect(ws.workspace.parent_id).toBe(id); expect(ws.list<Persona>('persona')).toHaveLength(150); }
  });

  it('loops in automations are detected and stopped', async () => {
    const { ws, engine } = await open(memStorage(), 'loop');
    await engine.start('sa.outbound_campaign', { mode: 'guided', seed: 'loop' });
    await prepareData(engine);
    const wf = ws.draft<Workflow>('crm', 'workflow', { name: 'Score updater', status: 'draft', trigger: { type: 'field_updated', field: 'custom.Score' }, steps: [{ id: 'x1', type: 'update_field', field: 'custom.Score', value: '1' }] });
    await ws.save([wf]);
    const c = ws.list<Contact>('contact')[0];
    await ws.save([ws.patch(c, { custom: { ...c.data.custom, Score: '0' } })]);
    await engine.activateWorkflow(wf.id);
    const exec = ws.list<WfExec>('wf_exec').find((x) => x.data.workflow_id === wf.id)!;
    expect(exec.data.errors.some((e) => /loop/i.test(e))).toBe(true);
    expect(exec.data.runs.filter((r) => r.contact_id === c.id).length).toBeLessThanOrEqual(3);
    expect(engine.coaching().some((x) => x.data.severity === 'critical' && /executed repeatedly/.test(x.data.message))).toBe(true);
  });
});

describe('fresh scenarios', () => {
  it('starts every scenario with no step already complete', async () => {
    for (const key of ['sa.outbound_campaign', 'cr.deliverability_recovery']) {
      const { engine } = await open(memStorage(), 'fresh-' + key);
      expect((await engine.start(key, { mode: 'guided', seed: 'fresh' })).ok).toBe(true);
      const done = engine.steps().filter((s) => s.passed).map((s) => s.key);
      expect(done, key).toEqual([]);
    }
  });
});
