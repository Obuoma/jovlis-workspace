/**
 * Regression tests for the December 2026 Lab QA bug register (BUG-01 to BUG-07).
 * Each test reproduces the original defect and fails if it returns.
 */
import { render, screen, waitFor, act } from '@testing-library/react';
import { WorkplaceProvider, useSim } from '../workplace/context';
import { ScenarioCentre } from '../sim/ui/Scenarios';
import { WorkplaceStore, type Rec } from '../workplace/store';
import { LocalBackend } from '../workplace/local';
import { buildSeed, SEED_VERSION } from '../workplace/seed';
import { SimEngine } from '../sim/engine';
import { campaignMetrics, variantMetrics } from '../sim/metrics';
import type { Campaign, Delivery } from '../sim/types';
import { answerAll, buildCampaign, prepareData } from './simScenario';

function memStorage() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; }
async function open(key = 'qa') {
  const ws = new WorkplaceStore(new LocalBackend(key, memStorage()), () => buildSeed(), SEED_VERSION);
  await ws.load(); const engine = new SimEngine(ws); engine.attach(); engine.syncClock(); return { ws, engine };
}

describe('QA bug register regressions', () => {
  it('BUG-01/02/15: a follow-up task with no work done does not inherit marks (no free categories, no earlier reply scores)', async () => {
    const { engine } = await open();
    await engine.start('sa.outbound_campaign', { mode: 'guided', seed: 'qa-1' });
    await prepareData(engine);
    const ids = await buildCampaign(engine);
    await engine.launch(ids.campId);
    for (let i = 0; i < 6; i++) { await engine.advance(engine.businessDaysMs(1), '+1'); await answerAll(engine); }
    const main = engine.assess()!;
    expect(main.categories.find((c) => c.key === 'communication')!.applicable).toBe(true);
    await engine.start('sa.pipeline_followup', { mode: 'guided' });
    const f = engine.assess()!;
    // before the fix: 49/100 with communication 93 (previous task) and compliance 100 (no steps)
    expect(f.categories.find((c) => c.key === 'communication')!.applicable).toBe(false);
    expect(f.categories.find((c) => c.key === 'compliance')!.applicable).toBe(false);
    // only the reminders made during the first task can count (judgement 25 of the 75 assessed points)
    expect(f.score).toBeLessThanOrEqual(34);
    // not-applicable checks do not count as scored passes
    for (const c of f.categories) for (const x of c.checks) if (x.na) expect(f.strengths).not.toContain(x.label);
  }, 60000);

  it('BUG-01: total is always out of 100 over the categories a task assesses', async () => {
    const { engine } = await open('qa-w');
    await engine.start('cr.deliverability_recovery', { mode: 'guided', seed: 'w' });
    const r = engine.assess()!;
    // BUG-16: the seeded "Everyone" audience no longer passes "Improve targeting" before any work
    expect(engine.steps().filter((s) => s.passed).map((s) => s.key)).toEqual([]);
    expect(r.score).toBe(0);
    expect(r.categories.map((c) => c.weight)).toEqual([30, 25, 20, 15, 10]);
  });

  it('BUG-03/04/05: campaign analytics use one consistent definition (per person, bounces hard+soft, placement of delivered)', () => {
    const d = (email: string, outcome: Delivery['outcome'], variant = 'A', response: Delivery['response'] = null, at = '2026-12-01T09:00:00Z'): Delivery => ({ contact_id: email, email, at, outcome, variant, step: 's', response, marketing: true });
    const dl: Delivery[] = [
      d('a@x.example', 'inbox', 'A'), d('a@x.example', 'inbox', 'A', 'positive_interest', '2026-12-03T09:00:00Z'), // two emails, one person, one reply
      d('b@x.example', 'spam', 'B', 'unsubscribe'), d('c@x.example', 'bounce_hard', 'A'), d('e@x.example', 'bounce_soft', 'B'),
      d('f@x.example', 'inbox', 'B', 'out_of_office'), d('g@x.example', 'throttled'), d('h@x.example', 'blocked_suppressed'),
    ];
    const m = campaignMetrics(dl);
    expect(m.emailsSent).toBe(6); expect(m.delivered).toBe(4); expect(m.bounced).toBe(2);
    expect(m.bounceRate).toBeCloseTo(2 / 6); expect(m.inboxPlacement).toBeCloseTo(3 / 4);
    expect(m.contactsReached).toBe(3); expect(m.contactsReplied).toBe(2); expect(m.replyRate).toBeCloseTo(2 / 3);
    expect(m.outOfOffice).toBe(1); expect(m.optOuts).toBe(1); expect(m.held).toBe(1); expect(m.blocked).toBe(1);
    const v = variantMetrics(dl);
    expect(v.find((x) => x.variant === 'A')).toMatchObject({ reached: 1, replied: 1, positive: 1 });
    expect(v.find((x) => x.variant === 'B')).toMatchObject({ reached: 2, replied: 1 });
  });

  it('BUG-05: on a real run, reply rate counts people and never exceeds 100%', async () => {
    const { ws, engine } = await open('qa-m');
    await engine.start('sa.outbound_campaign', { mode: 'guided', seed: 'qa-m' });
    await prepareData(engine);
    const ids = await buildCampaign(engine);
    await engine.launch(ids.campId);
    for (let i = 0; i < 8; i++) { await engine.advance(engine.businessDaysMs(1), '+1'); await answerAll(engine); }
    const m = campaignMetrics((ws.get(ids.campId) as Rec<Campaign>).data.deliveries);
    expect(m.contactsReplied).toBeLessThanOrEqual(m.contactsReached);
    expect(m.emailsSent).toBe(m.delivered + m.bounced);
    expect(m.responsesByType.reduce((s, [, n]) => s + n, 0)).toBe(m.contactsReplied);
  }, 60000);
});

describe('QA bug register regressions (screens)', () => {
  it('BUG-06/07: student view has no builder, and an unsubmitted assessment shows no step as done or not done', async () => {
    let eng: SimEngine | null = null;
    function Probe() { eng = useSim(); return null; }
    render(<WorkplaceProvider backend={new LocalBackend('qa-ui', memStorage())}><Probe /><ScenarioCentre isAdmin={false} /></WorkplaceProvider>);
    await waitFor(() => expect(eng?.ws.status).toBe('ready'));
    await act(async () => { await eng!.start('sa.outbound_campaign', { mode: 'assessment', seed: 'qa-a' }); });
    await waitFor(() => expect(screen.getAllByLabelText('Checked when you submit').length).toBeGreaterThan(5));
    expect(screen.queryByText(/steps complete/)).toBeNull();
    expect(screen.queryByLabelText('Done')).toBeNull();
    expect(screen.queryByRole('button', { name: /Scenario Builder/i })).toBeNull();
  }, 30000);
});
