/** Record shapes used by the workplace applications, plus the fictional people and time helpers. */
export interface Person { name: string; email: string; title: string; org: string; tz: string; colour: string; internal: boolean }

export interface Company { name: string; domain: string; industry: string; size: string; city: string; country: string; tags: string[]; description?: string }
export type Lifecycle = 'lead' | 'prospect' | 'customer' | 'former_customer';
export interface Contact { first: string; last: string; email: string; phone?: string; title?: string; company_id?: string | null; stage: Lifecycle; tags: string[]; custom: Record<string, string>; source?: string; owner?: string }
export type DealStage = 'qualify' | 'proposal' | 'negotiation' | 'won' | 'lost';
export interface Deal { name: string; company_id?: string | null; contact_id?: string | null; value: number; currency: string; stage: DealStage; close_date?: string; pipeline: string }
export interface Note { target_id: string; body: string; author: string }

export interface Attachment { record_id: string; name: string }
export interface Email {
  folder: string; thread_id: string; from: { name: string; email: string }; to: string[]; cc: string[]; subject: string; body: string; at: string;
  read: boolean; starred: boolean; labels: string[]; attachments: Attachment[]; in_reply_to?: string | null; simulated?: boolean;
  scenario?: { dates: string[]; from: string; to: string; tz: string; minutes: number; guest_email: string; exec_email: string };
}
export interface Template { name: string; subject: string; body: string }

export interface CalEvent {
  title: string; start: string; end: string; location?: string; attendees: string[]; description?: string; busy: boolean;
  recur?: { freq: 'daily' | 'weekly'; count: number } | null; source_record?: string | null; colour?: string; organiser?: string;
  responses?: Record<string, 'accepted' | 'declined' | 'pending'>;
}

export interface Folder { name: string; parent_id: string | null; colour?: string }
export interface DriveFile { name: string; mime: string; size: number; folder_id: string | null; content: string; starred?: boolean; shared_by?: string | null; permission: 'owner' | 'edit' | 'view'; opened_at?: string }
export interface DocVersion { at: string; html: string; label: string }
export interface Doc { title: string; html: string; text: string; folder_id: string | null; template?: string; event_id?: string | null; starred?: boolean; versions: DocVersion[]; shared_by?: string | null; permission?: 'owner' | 'edit' | 'view'; opened_at?: string }

export interface Project { name: string; description: string; colour: string; members: string[]; due?: string; client?: string }
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export interface Subtask { id: string; title: string; done: boolean }
export interface Comment { id: string; author: string; body: string; at: string }
export interface Task {
  title: string; project_id: string | null; status: TaskStatus; priority: Priority; assignee: string; due?: string; description?: string;
  subtasks: Subtask[]; depends_on: string[]; comments: Comment[]; source_record?: string | null; event_id?: string | null; contact_id?: string | null; order?: number;
}

export const ME = { name: 'You (Executive Assistant)', email: 'ea@kestrelvine.example' };

export const PEOPLE: Person[] = [
  { name: 'Amara Okafor', email: 'amara.okafor@kestrelvine.example', title: 'Managing Director', org: 'Kestrel & Vine Holdings', tz: 'Africa/Lagos', colour: '#7C3AED', internal: true },
  { name: 'Tunde Bakare', email: 'tunde.bakare@kestrelvine.example', title: 'Finance Director', org: 'Kestrel & Vine Holdings', tz: 'Africa/Lagos', colour: '#0EA5E9', internal: true },
  { name: 'Grace Mensah', email: 'grace.mensah@kestrelvine.example', title: 'Head of Operations', org: 'Kestrel & Vine Holdings', tz: 'Africa/Lagos', colour: '#10B981', internal: true },
  { name: 'Ifeoma Nwosu', email: 'ifeoma.nwosu@kestrelvine.example', title: 'Communications Lead', org: 'Kestrel & Vine Holdings', tz: 'Africa/Lagos', colour: '#F59E0B', internal: true },
  { name: 'Samuel Adeyemi', email: 'samuel.adeyemi@kestrelvine.example', title: 'Projects Coordinator', org: 'Kestrel & Vine Holdings', tz: 'Africa/Lagos', colour: '#EF4444', internal: true },
  { name: 'Daniel Reyes', email: 'daniel.reyes@northwind-logistics.example', title: 'Chief Operating Officer', org: 'Northwind Logistics', tz: 'Europe/London', colour: '#2563EB', internal: false },
  { name: 'Priya Shah', email: 'priya.shah@harbourfinch.example', title: 'Partner', org: 'Harbour & Finch Legal', tz: 'Europe/London', colour: '#DB2777', internal: false },
  { name: 'Lena Fischer', email: 'lena.fischer@aldercapital.example', title: 'Head of Partnerships', org: 'Alder Capital', tz: 'Europe/Berlin', colour: '#0891B2', internal: false },
  { name: 'Kwame Asante', email: 'kwame.asante@goldcoastagri.example', title: 'Chief Executive', org: 'Gold Coast Agri', tz: 'Africa/Accra', colour: '#65A30D', internal: false },
];
export const personByEmail = (e: string) => PEOPLE.find((p) => p.email.toLowerCase() === e.toLowerCase());
export const displayName = (e: string) => (e.toLowerCase() === ME.email ? 'You' : personByEmail(e)?.name ?? e);
export const TEAM = PEOPLE.filter((p) => p.internal);
export const initials = (n: string) => n.replace(/\(.*\)/, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

// ------------------------------------------------------------------ time
export const WORK_TZ = 'Africa/Lagos';
export const TIMEZONES = ['Africa/Lagos', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'Asia/Dubai', 'Africa/Accra'];

/** Wall-clock parts of an instant in a time zone. */
export function partsIn(iso: string | Date, tz: string) {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), weekday: p.weekday };
}
/** Offset of a time zone from UTC at an instant, in minutes. */
export function tzOffset(tz: string, at: Date) {
  const p = partsIn(at, tz);
  const asUtc = Date.UTC(Number(p.date.slice(0, 4)), Number(p.date.slice(5, 7)) - 1, Number(p.date.slice(8, 10)), p.hour, p.minute);
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}
/** ISO instant for a wall-clock date and time in a time zone. */
export function zoned(date: string, hhmm: string, tz: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const guess = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h, m));
  const off = tzOffset(tz, guess);
  return new Date(guess.getTime() - off * 60000).toISOString();
}
export const addDays = (date: string, n: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Current time for every application: the shared virtual clock when a scenario runs, otherwise real time. */
let clockOffset = 0;
export const setClockOffset = (ms: number) => { clockOffset = ms; };
export const nowDate = () => new Date(Date.now() + clockOffset);
export const todayIn = (tz: string) => partsIn(nowDate(), tz).date;
/** Monday of the week containing date (ISO weeks). */
export const mondayOf = (date: string) => { const d = new Date(`${date}T12:00:00Z`); const dow = (d.getUTCDay() + 6) % 7; return addDays(date, -dow); };
export const fmtTime = (iso: string, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
export const fmtDate = (date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
export function fmtWhen(iso: string) {
  const d = new Date(iso); const now = nowDate();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const diff = (now.getTime() - d.getTime()) / 86400000;
  if (diff < 6 && diff > 0) return d.toLocaleDateString('en-GB', { weekday: 'short' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
export const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => new Date(a.start) < new Date(b.end) && new Date(a.end) > new Date(b.start);

/** Expands recurring events into occurrences between two instants. Occurrence ids are `${id}#${n}`. */
export function occurrences<T extends { id: string; data: CalEvent }>(events: T[], from: Date, to: Date) {
  const out: { id: string; base: T; start: string; end: string; n: number }[] = [];
  for (const e of events) {
    const count = e.data.recur ? Math.min(Math.max(e.data.recur.count, 1), 104) : 1;
    const step = e.data.recur?.freq === 'daily' ? 1 : 7;
    const s0 = new Date(e.data.start).getTime(); const dur = new Date(e.data.end).getTime() - s0;
    for (let n = 0; n < count; n++) {
      const s = s0 + n * step * 86400000;
      if (s > to.getTime()) break;
      if (s + dur < from.getTime()) continue;
      out.push({ id: `${e.id}#${n}`, base: e, start: new Date(s).toISOString(), end: new Date(s + dur).toISOString(), n });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

export const htmlToText = (html: string) => {
  if (typeof document === 'undefined') return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const d = document.createElement('div'); d.innerHTML = html; return (d.textContent ?? '').replace(/\s+/g, ' ').trim();
};
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
