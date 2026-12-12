/**
 * Cross-application actions. Each one writes every affected record in ONE save, so the workplace never
 * ends up half-updated (e.g. a meeting without its invitation, or an agenda outside Drive).
 */
import type { Rec, WorkplaceStore, Change } from './store';
import { uuid } from './store';
import { ME, PEOPLE, displayName, escapeHtml, fmtDate, fmtTime, partsIn, personByEmail, htmlToText, nowDate, WORK_TZ, type CalEvent, type Doc, type Email, type Task, type Folder, type Contact } from './model';

import { simHooks } from '../sim/hooks';
export const SAFE_DOMAIN = /@[a-z0-9.-]+\.example$/i;

/** Agenda template for a meeting. */
export function agendaHtml(ev: CalEvent, tz = WORK_TZ) {
  const p = partsIn(ev.start, tz);
  const who = ev.attendees.map((a) => `<li>${escapeHtml(displayName(a))}${personByEmail(a) ? `, ${escapeHtml(personByEmail(a)!.title)}, ${escapeHtml(personByEmail(a)!.org)}` : ''}</li>`).join('');
  return `<h1>Agenda: ${escapeHtml(ev.title)}</h1>
<p><strong>Date:</strong> ${fmtDate(p.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}<br><strong>Time:</strong> ${fmtTime(ev.start, tz)} to ${fmtTime(ev.end, tz)} (${tz.replace('_', ' ')})<br><strong>Location:</strong> ${escapeHtml(ev.location || 'Video call')}</p>
<h2>Attendees</h2><ul>${who}</ul>
<h2>Objectives</h2><p>What this meeting needs to decide.</p>
<h2>Agenda items</h2>
<table><tbody><tr><th>Item</th><th>Lead</th><th>Time</th></tr><tr><td>Introductions and purpose</td><td></td><td>5 min</td></tr><tr><td></td><td></td><td></td></tr><tr><td>Next steps and owners</td><td></td><td>5 min</td></tr></tbody></table>
<h2>Actions</h2><ul><li></li></ul>`;
}

export function folderBySeed(ws: WorkplaceStore, key: string) { return ws.bySeed(key) as Rec<Folder> | undefined; }

export async function createAgenda(ws: WorkplaceStore, ev: Rec<CalEvent>): Promise<string | null> {
  const existing = ws.list<Doc>('doc', (d) => d.data.event_id === ev.id)[0];
  if (existing) return existing.id;
  const folder = folderBySeed(ws, 'va.folder.meetings');
  const html = agendaHtml(ev.data);
  const d = ws.draft<Doc>('documents', 'doc', { title: `Agenda: ${ev.data.title}`, html, text: htmlToText(html), folder_id: folder?.id ?? null, template: 'agenda', event_id: ev.id, versions: [], permission: 'owner' });
  const ok = await ws.save([d], [{ app: 'documents', type: 'documents.created', record_id: d.id, summary: `Agenda created for "${ev.data.title}"`, payload: { event_id: ev.id, template: 'agenda' } }]);
  return ok ? d.id : null;
}

export async function createFollowUps(ws: WorkplaceStore, projectId: string, items: { title: string; due: string; assignee: string; priority: Task['priority'] }[], link: { event_id?: string | null; source_record?: string | null }) {
  const changes = items.filter((i) => i.title.trim()).map((i, n) => ws.draft<Task>('projects', 'task', {
    title: i.title.trim(), project_id: projectId, status: 'todo', priority: i.priority, assignee: i.assignee, due: i.due,
    subtasks: [], depends_on: [], comments: [], event_id: link.event_id ?? null, source_record: link.source_record ?? null, order: Date.now() + n,
  }));
  if (!changes.length) return false;
  return ws.save(changes, changes.map((c) => ({ app: 'projects' as const, type: 'projects.task_created', record_id: c.id, summary: `Task "${c.data.title}" created`, payload: { project_id: projectId, ...link } })));
}

export function quote(e: Email) {
  return `<p><br></p><blockquote><p>On ${new Date(e.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, ${escapeHtml(e.from.name)} wrote:</p>${e.body}</blockquote>`;
}

/**
 * Sends an email inside the synthetic workplace only. Recipients outside *.example are refused before
 * anything is saved. Fictional people reply with deterministic, scripted messages.
 */
export async function sendEmail(ws: WorkplaceStore, draft: { id?: string; to: string[]; cc: string[]; subject: string; body: string; thread_id?: string; in_reply_to?: string | null; attachments: Email['attachments'] }): Promise<{ ok: boolean; error?: string; id?: string }> {
  const all = [...draft.to, ...draft.cc].map((x) => x.trim()).filter(Boolean);
  if (!draft.to.length) return { ok: false, error: 'Add at least one recipient.' };
  const bad = all.filter((a) => !SAFE_DOMAIN.test(a));
  if (bad.length) return { ok: false, error: `The Simulation Lab only delivers to fictional addresses ending in .example. Remove: ${bad.join(', ')}` };
  if (!draft.subject.trim()) return { ok: false, error: 'Add a subject.' };
  const now = nowDate().toISOString();
  const data: Email = { folder: 'sent', thread_id: draft.thread_id ?? uuid(), from: { name: ME.name, email: ME.email }, to: draft.to, cc: draft.cc, subject: draft.subject, body: draft.body, at: now, read: true, starred: false, labels: [], attachments: draft.attachments, in_reply_to: draft.in_reply_to ?? null };
  const prev = draft.id ? ws.get(draft.id) : undefined;
  const change: Change = prev ? { id: prev.id, app: 'mail', kind: 'email', data } : ws.draft('mail', 'email', data);
  const ok = await ws.save([change], [{ app: 'mail', type: 'mail.sent', record_id: change.id, summary: `Email sent: "${draft.subject}"`, payload: { to: draft.to, cc: draft.cc, thread_id: data.thread_id, simulated: true } }]);
  if (!ok) return { ok: false, error: ws.error?.message };
  scheduleReplies(ws, { ...data }, change.id!);
  simHooks.emailSent?.(change.id!, data);
  return { ok: true, id: change.id };
}

/** Deterministic replies from fictional colleagues and clients, delivered a few seconds later. */
export function scriptedReply(sent: Email, recipient: string): string | null {
  const p = personByEmail(recipient);
  if (!p) return null;
  const text = htmlToText(sent.body).toLowerCase() + ' ' + sent.subject.toLowerCase();
  const first = p.name.split(' ')[0];
  if (/invitation:/i.test(sent.subject)) return null; // invitations are answered through the calendar
  if (p.email.startsWith('daniel.reyes') && /(confirm|meeting|tuesday|wednesday|\d{1,2}[:.]\d{2})/.test(text))
    return `Thanks for organising this. The time works for me and I have accepted the invitation. I will review the agenda beforehand.\n\nBest,\n${first}`;
  if (p.email.startsWith('amara.okafor') && /(confirm|booked|scheduled|meeting)/.test(text))
    return `Perfect, thank you. Please make sure the pre-read goes to Daniel two days before.\n\n${first}`;
  if (/(attached|attachment|please find)/.test(text) && !sent.attachments.length)
    return `Hi, I think the attachment is missing. Could you resend it?\n\n${first}`;
  return `Thanks, received. I will come back to you if I have questions.\n\n${first}`;
}

const replyTimers = new Set<ReturnType<typeof setTimeout>>();
function scheduleReplies(ws: WorkplaceStore, sent: Email, sentId: string) {
  const to = sent.to.filter((x) => personByEmail(x));
  to.forEach((addr, i) => {
    const body = scriptedReply(sent, addr);
    if (!body) return;
    const p = personByEmail(addr)!;
    const t = setTimeout(() => {
      replyTimers.delete(t);
      const reply: Email = { folder: 'inbox', thread_id: sent.thread_id, from: { name: p.name, email: p.email }, to: [ME.email], cc: [], subject: sent.subject.startsWith('Re:') ? sent.subject : `Re: ${sent.subject}`, body: body.split('\n\n').map((x) => `<p>${escapeHtml(x).replace(/\n/g, '<br>')}</p>`).join(''), at: nowDate().toISOString(), read: false, starred: false, labels: [], attachments: [], in_reply_to: sentId, simulated: true };
      const c = ws.draft('mail', 'email', reply);
      void ws.save([c], [{ app: 'mail', type: 'mail.received', record_id: c.id, summary: `Simulated reply from ${p.name}`, payload: { thread_id: sent.thread_id, simulated: true } }]);
    }, 3500 + i * 2000);
    replyTimers.add(t);
  });
}

/** Saves a calendar event and, for new events with guests, a simulated invitation in Sent. */
export async function saveEvent(ws: WorkplaceStore, data: CalEvent, existing?: Rec<CalEvent>) {
  const guests = data.attendees.filter((a) => a.toLowerCase() !== ME.email);
  const changes: Change[] = [];
  const acts = [];
  let id: string;
  if (existing) { const c = ws.patch(existing, data); changes.push(c); id = existing.id; acts.push({ app: 'calendar' as const, type: 'calendar.event_updated', record_id: id, summary: `Event "${data.title}" updated` }); }
  else {
    const responses: CalEvent['responses'] = Object.fromEntries(guests.map((g) => [g, personByEmail(g) ? 'accepted' : 'pending']));
    const c = ws.draft<CalEvent>('calendar', 'event', { ...data, organiser: ME.email, responses }); changes.push(c); id = c.id;
    acts.push({ app: 'calendar' as const, type: 'calendar.event_created', record_id: id, summary: `Event "${data.title}" scheduled`, payload: { source_record: data.source_record ?? null } });
    if (guests.length && guests.every((g) => SAFE_DOMAIN.test(g))) {
      const when = `${fmtDate(partsIn(data.start, WORK_TZ).date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${fmtTime(data.start, WORK_TZ)} to ${fmtTime(data.end, WORK_TZ)} (Lagos time)`;
      const inv = ws.draft<Email>('mail', 'email', { folder: 'sent', thread_id: uuid(), from: { name: ME.name, email: ME.email }, to: guests, cc: [], subject: `Invitation: ${data.title}`, body: `<p>You are invited to <strong>${escapeHtml(data.title)}</strong>.</p><p>${when}<br>${escapeHtml(data.location || 'Video call')}</p>`, at: nowDate().toISOString(), read: true, starred: false, labels: ['Calendar'], attachments: [], simulated: true });
      changes.push(inv);
      acts.push({ app: 'mail' as const, type: 'mail.invitation_sent', record_id: inv.id, summary: `Invitation sent for "${data.title}" (simulated)`, payload: { event_id: id } });
    }
  }
  const ok = await ws.save(changes, acts);
  if (ok) simHooks.eventSaved?.(id, { ...(ws.get(id)?.data as CalEvent) }, !existing);
  return ok ? id : null;
}

export function conflictsFor(ws: WorkplaceStore, start: string, end: string, ignoreId?: string) {
  return ws.list<CalEvent>('event', (e) => e.id !== ignoreId && (e.data.busy ?? true)).flatMap((e) => {
    const count = e.data.recur ? e.data.recur.count : 1; const step = e.data.recur?.freq === 'daily' ? 1 : 7;
    const s0 = new Date(e.data.start).getTime(); const dur = new Date(e.data.end).getTime() - s0;
    const hits = [];
    for (let n = 0; n < Math.min(count, 104); n++) { const s = s0 + n * step * 86400000; if (s < new Date(end).getTime() && s + dur > new Date(start).getTime()) hits.push({ ev: e, start: new Date(s).toISOString(), end: new Date(s + dur).toISOString() }); }
    return hits;
  });
}

export const contactName = (c: Contact) => `${c.first} ${c.last}`.trim();
export const peopleSuggestions = (ws: WorkplaceStore) => {
  const map = new Map<string, string>();
  PEOPLE.forEach((p) => map.set(p.email, p.name));
  ws.list<Contact>('contact').forEach((c) => c.data.email && map.set(c.data.email, contactName(c.data)));
  return [...map.entries()].map(([email, name]) => ({ email, name }));
};
