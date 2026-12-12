import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { WorkplaceStore } from '../workplace/store';
import { LocalBackend } from '../workplace/local';
import { buildSeed, SEED_VERSION } from '../workplace/seed';
import { createAgenda, createFollowUps, saveEvent, sendEmail, conflictsFor } from '../workplace/actions';
import { duplicateGroups, mergeChanges } from '../workplace/apps/Crm';
import { parseCsv, toCsv } from '../workplace/kit';
import { WorkplaceProvider } from '../workplace/context';
import { MailApp } from '../workplace/apps/Mail';
import { Launcher } from '../workplace/Launcher';
import { sanitize } from '../workplace/apps/Documents';
import { zoned, type CalEvent, type Contact, type Doc, type Email, type Note, type Task } from '../workplace/model';
import type { Rec } from '../workplace/store';

function memStorage() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; }
async function fresh(storage = memStorage()) {
  const ws = new WorkplaceStore(new LocalBackend('t', storage), () => buildSeed(), SEED_VERSION);
  await ws.load();
  return { ws, storage };
}
const check = async (ws: WorkplaceStore) => { const r = await ws.backend.scenarioCheck(); if (!r.ok) throw new Error(r.error.message); return Object.fromEntries(r.checks.map((c) => [c.key, c.passed])); };

/** Runs the executive meeting scenario the way a student would, through the same actions the apps use. */
async function doScenario(ws: WorkplaceStore, slot: { day: 0 | 1; time: string } = { day: 1, time: '14:00' }) {
  const req = ws.bySeed('va.mail.request') as Rec<Email>;
  const w = req.data.scenario!;
  await ws.log([{ app: 'calendar', type: 'calendar.viewed', summary: 'viewed' }]);
  const start = zoned(w.dates[slot.day], slot.time, w.tz);
  const end = new Date(new Date(start).getTime() + w.minutes * 60000).toISOString();
  const evId = await saveEvent(ws, { title: 'Northwind partnership', start, end, attendees: ['ea@kestrelvine.example', w.exec_email, w.guest_email], busy: true, source_record: req.id });
  expect(evId).toBeTruthy();
  const ev = ws.get(evId!) as Rec<CalEvent>;
  const docId = await createAgenda(ws, ev);
  expect(docId).toBeTruthy();
  const r = await sendEmail(ws, { to: [w.guest_email], cc: [w.exec_email], subject: `Re: ${req.data.subject}`, body: '<p>Confirmed for Wednesday at 14:00 Lagos time.</p>', thread_id: req.data.thread_id, in_reply_to: req.id, attachments: [{ record_id: docId!, name: 'Agenda' }] });
  expect(r.ok).toBe(true);
  const proj = ws.bySeed('va.project.northwind')!;
  expect(await createFollowUps(ws, proj.id, [{ title: 'Send pre-read to Daniel', due: w.dates[0], assignee: 'ea@kestrelvine.example', priority: 'high' }, { title: 'Prepare cost model', due: w.dates[1], assignee: 'ea@kestrelvine.example', priority: 'medium' }], { event_id: evId, source_record: req.id })).toBe(true);
  return { evId: evId!, docId: docId! };
}

describe('workplace store (offline backend)', () => {
  it('loads the synthetic company once and keeps it after a refresh', async () => {
    const { ws, storage } = await fresh();
    expect(ws.list('email').length).toBeGreaterThan(5);
    expect(ws.list('contact').length).toBe(9);
    const n = ws.all().length;
    const again = await fresh(storage); // a "refresh": new store, same browser storage
    expect(again.ws.all().length).toBe(n);
  });

  it('runs the executive meeting scenario end to end and every check passes, also after a refresh', async () => {
    const { ws, storage } = await fresh();
    expect(Object.values(await check(ws)).some(Boolean)).toBe(false);
    const { evId, docId } = await doScenario(ws);
    const c = await check(ws);
    expect(c).toEqual({ calendar: true, meeting: true, conflict: true, agenda: true, drive: true, confirm: true, tasks: true });
    // cross-app links are real records
    expect((ws.get(docId) as Rec<Doc>).data.folder_id).toBe(ws.bySeed('va.folder.meetings')!.id);
    expect(ws.list<Task>('task', (t) => t.data.event_id === evId)).toHaveLength(2);
    expect(ws.list<Email>('email', (e) => e.data.subject.startsWith('Invitation:'))).toHaveLength(1);
    const reloaded = await fresh(storage);
    expect(Object.values(await check(reloaded.ws)).every(Boolean)).toBe(true);
  });

  it('detects a clash with the board preparation and fails the conflict check', async () => {
    const { ws } = await fresh();
    const req = ws.bySeed('va.mail.request') as Rec<Email>;
    const start = zoned(req.data.scenario!.dates[0], '14:30', 'Africa/Lagos');
    const end = new Date(new Date(start).getTime() + 45 * 60000).toISOString();
    expect(conflictsFor(ws, start, end).map((c) => c.ev.data.title)).toContain('Board pack preparation (Amara)');
    await doScenario(ws, { day: 0, time: '14:30' });
    const c = await check(ws);
    expect(c.meeting).toBe(true);
    expect(c.conflict).toBe(false);
  });

  it('refuses to send to an address outside the synthetic workplace and saves nothing', async () => {
    const { ws } = await fresh();
    const before = ws.list('email').length;
    const r = await sendEmail(ws, { to: ['someone@gmail.com'], cc: [], subject: 'Hi', body: '<p>x</p>', attachments: [] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/\.example/);
    expect(ws.list('email').length).toBe(before);
  });

  it('a fictional person replies with a scripted message on the same thread', async () => {
    vi.useFakeTimers();
    const { ws } = await fresh();
    const req = ws.bySeed('va.mail.request') as Rec<Email>;
    await sendEmail(ws, { to: ['daniel.reyes@northwind-logistics.example'], cc: [], subject: 'Re: meeting', body: '<p>Can you confirm Wednesday 14:00?</p>', thread_id: req.data.thread_id, attachments: [] });
    await vi.advanceTimersByTimeAsync(4000);
    vi.useRealTimers();
    await waitFor(() => expect(ws.list<Email>('email', (e) => e.data.simulated === true && e.data.folder === 'inbox' && e.data.thread_id === req.data.thread_id)).toHaveLength(1));
  });

  it('reports an edit made elsewhere as a conflict instead of overwriting it', async () => {
    const storage = memStorage();
    const a = (await fresh(storage)).ws;
    const b = (await fresh(storage)).ws;
    const ca = a.bySeed('va.ct.daniel') as Rec<Contact>;
    expect(await a.save([a.patch(ca, { title: 'COO (edited in tab A)' })])).toBe(true);
    const cb = b.bySeed('va.ct.daniel') as Rec<Contact>;
    expect(await b.save([b.patch(cb, { title: 'edited in tab B' })])).toBe(false);
    expect(b.error?.reason).toBe('version_conflict');
    expect((b.get(cb.id) as Rec<Contact>).data.title).toBe('Chief Operating Officer'); // rolled back
  });

  it('reset returns the company to the start and earlier evidence no longer counts', async () => {
    const { ws } = await fresh();
    await doScenario(ws);
    expect(await ws.reset()).toBe(true);
    const c = await check(ws);
    expect(Object.values(c).some(Boolean)).toBe(false);
    expect(ws.list('task').length).toBe(7);
  });

  it('finds the duplicate Daniel Reyes and merges notes and deals into the kept record', async () => {
    const { ws } = await fresh();
    const groups = duplicateGroups(ws.list<Contact>('contact'));
    expect(groups).toHaveLength(1);
    const dup = groups[0].find((c) => c.seed_key === 'va.ct.dup')!;
    const keep = groups[0].find((c) => c.seed_key === 'va.ct.daniel')!;
    await ws.save([ws.draft<Note>('crm', 'note', { target_id: dup.id, body: 'Met at a trade fair', author: 'You' })]);
    expect(await ws.save(mergeChanges(ws, keep, [dup]))).toBe(true);
    expect(ws.get(dup.id)?.deleted).toBe(true);
    expect(ws.list<Note>('note', (n) => n.data.target_id === keep.id).length).toBe(2);
    expect((ws.get(keep.id) as Rec<Contact>).data.tags).toContain('Imported');
    expect(duplicateGroups(ws.list<Contact>('contact'))).toHaveLength(0);
  });
});

describe('helpers', () => {
  it('CSV round-trips quotes, commas and new lines', () => {
    const rows = [['Name', 'Note'], ['Ada, Obi', 'said "hi"\nthen left']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it('document sanitiser strips scripts, handlers and unsafe links', () => {
    const out = sanitize('<p onclick="x()">Hi<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">l</a><a href="https://a.example">ok</a></p>');
    expect(out).not.toMatch(/script|onclick|onerror|javascript|<img/);
    expect(out).toContain('href="https://a.example"');
  });
});

describe('workplace UI', () => {
  beforeEach(() => localStorage.clear());
  it('Mail shows the executive request and opens it', async () => {
    render(<WorkplaceProvider backend={new LocalBackend('ui-mail', memStorage())}><MailApp /></WorkplaceProvider>);
    fireEvent.click(await screen.findByText('Meeting with Daniel Reyes (Northwind) next week'));
    expect(await screen.findByRole('button', { name: 'Schedule meeting' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Meeting with Daniel Reyes (Northwind) next week' })).toBeTruthy();
  });
  it('the launcher hides unbuilt applications from students and shows all 57 to administrators in development view', async () => {
    const backend = new LocalBackend('ui-launch', memStorage());
    const { unmount } = render(<WorkplaceProvider backend={backend}><Launcher code="VA" isAdmin={false} level={1} adminView={false} go={() => undefined} /></WorkplaceProvider>);
    expect(await screen.findByRole('button', { name: 'Open JOVLIS Mail' })).toBeTruthy();
    expect(screen.queryByText('JOVLIS Sheets')).toBeNull();
    expect(screen.queryByText(/Not built yet/)).toBeNull();
    unmount();
    render(<WorkplaceProvider backend={backend}><Launcher code="VA" isAdmin level={5} adminView go={() => undefined} /></WorkplaceProvider>);
    fireEvent.click(await screen.findByLabelText(/Development view/));
    await waitFor(() => expect(screen.getAllByRole('listitem').length).toBeGreaterThanOrEqual(57));
    expect(screen.getAllByText('Not built yet').length).toBe(57 - 8);
  });
});
