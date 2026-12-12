/** Academy, Playbook and the Watch and Build demonstration (learning integration, December 2026). */
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { WorkplaceProvider, useSim } from '../workplace/context';
import { WorkplaceStore } from '../workplace/store';
import { LocalBackend } from '../workplace/local';
import { buildSeed, SEED_VERSION } from '../workplace/seed';
import { SimEngine } from '../sim/engine';
import { importCsv, mergeAll, suppressFromCsv, suppressOptOuts } from '../sim/ops';
import type { Contact, DriveFile, Email } from '../workplace/model';
import type { Persona } from '../sim/types';
import { WorkplaceAssistant } from '../workplace/Assistant';
import { PLAYBOOK, playbookFor } from '../learn/playbook';
import { ACADEMY, LESSON_PATHS } from '../learn/academy';
import { WATCH, WB_ALONG, WB_TURN, mistakeHelp, yourTurnOutcome } from '../learn/watchBuild';
// @ts-ignore node built-in, available to vitest only
import { existsSync, readFileSync } from 'node:fs';
declare const process: { env: Record<string, string | undefined> };
// The curriculum is private and never committed; when it is present (project workspace) lesson ids are checked against it.
const CURRICULUM = process.env.JOVLIS_CURRICULUM ?? '/mnt/project-files/jovlis/curriculum/normalised.json';
const normalised = existsSync(CURRICULUM) ? JSON.parse(readFileSync(CURRICULUM, 'utf8')) : null;

function memStorage() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; }
async function open(key = 'learn') {
  const ws = new WorkplaceStore(new LocalBackend(key, memStorage()), () => buildSeed(), SEED_VERSION);
  await ws.load(); const engine = new SimEngine(ws); engine.attach(); engine.syncClock(); return { ws, engine };
}
const file = (e: SimEngine, n: string) => e.ws.list<DriveFile>('file').find((f) => f.data.name === n)!.data.content!;
async function cleanAll(e: SimEngine, name: string) {
  const b = e.ws.list<Email & { sim?: { brief?: string } }>('email').find((x) => x.data.sim?.brief)!; await e.ws.save([e.ws.patch(b, { read: true })]);
  await importCsv(e.ws, file(e, name), { owner: 'Student' }); await e.processDue(); await mergeAll(e.ws); await e.verifyContacts();
  for (const k of ['tag_invalid', 'phones', 'names', 'stage_lead'] as const) await e.bulkContacts(k);
  await suppressFromCsv(e, file(e, 'Old suppression list.csv'), 'Old'); await suppressOptOuts(e);
}

describe('Academy and Playbook content', () => {
  it('every Academy entry covers the ten required headings and links only to real lesson ids', () => {
    const ids = new Set<string>(normalised ? (normalised as { lessons: { lesson_id: string }[] }).lessons.map((l) => l.lesson_id) : []);
    const has = (id: string) => !normalised || ids.has(id);
    for (const a of Object.values(ACADEMY)) {
      expect(a.what && a.why && a.example).toBeTruthy();
      for (const k of ['terms', 'features', 'steps', 'mistakes', 'practices', 'security', 'troubleshooting'] as const) expect([a.app, k, (a[k] as unknown[]).length > 0]).toEqual([a.app, k, true]);
      for (const l of a.lessons) expect([a.app, l, has(l)]).toEqual([a.app, l, true]);
      expect(a.status).not.toBe('approved'); // nothing is published without academic approval
    }
    for (const p of LESSON_PATHS) expect(has(p.lesson)).toBe(true);
  });
  it('Playbook puts articles for the next step first and hides answer-revealing ones during an assessment', () => {
    const practice = playbookFor({ app: 'crm', stepKeys: ['import'], assessment: false });
    expect(practice.articles[0].steps).toContain('import');
    const exam = playbookFor({ app: 'crm', stepKeys: ['import'], assessment: true });
    expect(exam.articles.some((a) => a.revealsAnswers)).toBe(false);
    expect(exam.hidden).toBe(PLAYBOOK.filter((a) => a.revealsAnswers).length);
    expect(exam.articles.some((a) => a.kind === 'security')).toBe(true);
  });
});

describe('Watch and Build: import and clean a contact list', () => {
  it('Build Along starts with an empty CRM, the lead file in Drive and no step done; checks follow the real records', async () => {
    const { ws, engine } = await open('wb1');
    expect((await engine.start(WB_ALONG.key, { mode: 'guided', type: 'task', seed: 'along-1' })).ok).toBe(true);
    expect(ws.list('contact')).toHaveLength(0);
    expect(ws.list<DriveFile>('file').some((f) => f.data.name === 'Trade fair leads.csv')).toBe(true);
    expect(engine.steps().filter((s) => s.passed)).toHaveLength(0);
    // a typical mistake: import without custom fields
    await importCsv(ws, file(engine, 'Trade fair leads.csv'), { owner: 'Student', customFields: false });
    const steps = engine.steps();
    expect(steps.find((s) => s.key === 'import')!.passed).toBe(true);
    expect(steps.find((s) => s.key === 'fields')!.passed).toBe(false);
    expect(mistakeHelp(engine, steps, {}).join(' ')).toMatch(/without their extra columns/);
    // regressions are explained
    expect(mistakeHelp(engine, steps, { fields: true }).join(' ')).toMatch(/undid/);
  });

  it('Build Along completes when the records are clean, and Your Turn uses a different, larger list judged on records only', async () => {
    const { ws, engine } = await open('wb2');
    await engine.start(WB_ALONG.key, { mode: 'guided', type: 'task', seed: 'along-2' });
    await cleanAll(engine, 'Trade fair leads.csv');
    expect(engine.steps().filter((s) => !s.passed).map((s) => `${s.key}: ${s.detail}`)).toEqual([]);
    const alongPeople = new Set(ws.list<Persona>('persona').map((p) => p.data.true_email));
    await engine.start(WB_TURN.key, { mode: 'free', type: 'task', seed: 'turn-2' });
    expect(ws.list('contact')).toHaveLength(0);
    expect(ws.list<DriveFile>('file').some((f) => f.data.name === 'Partner referrals.csv')).toBe(true);
    const turnPeople = ws.list<Persona>('persona').map((p) => p.data.true_email);
    expect(turnPeople.length).toBe(80);
    expect(turnPeople.filter((e) => alongPeople.has(e)).length).toBe(0);
    expect(yourTurnOutcome(engine.steps()).score).toBe(0);
    await cleanAll(engine, 'Partner referrals.csv');
    const out = yourTurnOutcome(engine.steps());
    expect(out.missing).toEqual([]); expect(out.score).toBe(100);
    expect(ws.list<Contact>('contact').length).toBeGreaterThan(60);
  }, 60000);

  it('the Watch script covers every graded step and each step can be completed by its fallback in a demo workspace', async () => {
    const { ws, engine } = await open('wb3');
    await engine.start(WB_ALONG.key, { mode: 'guided', type: 'demo', seed: 'watch-demo' });
    expect(ws.workspace.type).toBe('demo');
    const graded = new Set(WB_ALONG.steps.map((s) => s.key));
    for (const w of WATCH) { await w.fallback(engine, 'Trade fair leads.csv'); }
    for (const k of graded) if (k !== 'fields') expect(WATCH.some((w) => w.key === k)).toBe(true);
    expect(engine.steps().filter((s) => !s.passed).map((s) => s.key)).toEqual([]);
  }, 60000);
});

describe('side panel', () => {
  function Probe({ cb }: { cb: (e: SimEngine) => void }) { cb(useSim()); return null; }
  it('reviewers see draft Academy content; students see that it awaits approval; an open assessment closes the Academy', async () => {
    let eng: SimEngine | null = null;
    const { rerender } = render(<WorkplaceProvider backend={new LocalBackend('panel', memStorage())}><Probe cb={(e) => { eng = e; }} /><WorkplaceAssistant appKey="crm" reviewer onClose={() => {}} /></WorkplaceProvider>);
    await waitFor(() => expect(eng?.ws.status).toBe('ready'));
    fireEvent.click(screen.getByRole('button', { name: 'Academy' }));
    expect(screen.getByText('CRM: customer records you can trust', { selector: 'div' })).toBeTruthy();
    expect(screen.getByText('Common mistakes')).toBeTruthy();
    rerender(<WorkplaceProvider backend={new LocalBackend('panel', memStorage())}><Probe cb={(e) => { eng = e; }} /><WorkplaceAssistant appKey="crm" onClose={() => {}} /></WorkplaceProvider>);
    await waitFor(() => expect(screen.getByText(/waiting for academic approval/)).toBeTruthy());
  });
  it('during an Assessment-mode scenario the Academy and Watch and Build are closed and the assistant tips are off', async () => {
    let eng: SimEngine | null = null;
    render(<WorkplaceProvider backend={new LocalBackend('panel2', memStorage())}><Probe cb={(e) => { eng = e; }} /><WorkplaceAssistant appKey="crm" reviewer onClose={() => {}} /></WorkplaceProvider>);
    await waitFor(() => expect(eng?.ws.status).toBe('ready'));
    await act(async () => { await eng!.start('sa.outbound_campaign', { mode: 'assessment', seed: 'ax' }); });
    fireEvent.click(screen.getByRole('button', { name: 'Assistant' }));
    await waitFor(() => expect(screen.getByText(/hints and the knowledge base are switched off/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Academy' }));
    expect(screen.getByText(/Academy is closed until you submit/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Watch & Build' }));
    expect(screen.getByText(/closed while an assessment is open/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Playbook' }));
    expect(screen.getByText(/hidden until you submit/)).toBeTruthy();
  });
});
