/**
 * Synthetic workplace: Kestrel & Vine Holdings (fictional). Small, hand-checked dataset that every
 * student receives in their own private workspace. Dates are relative to the day it is loaded.
 * All people, companies, domains (.example) and numbers are invented.
 */
import { uuid, type SeedRec, type AppKey } from './store';
import { addDays, mondayOf, todayIn, WORK_TZ, zoned, ME, type CalEvent, type Company, type Contact, type Deal, type Doc, type DriveFile, type Email, type Folder, type Note, type Project, type Task, type Template } from './model';

export const SEED_VERSION = 1;

const A = 'amara.okafor@kestrelvine.example';
const T = 'tunde.bakare@kestrelvine.example';
const G = 'grace.mensah@kestrelvine.example';
const I = 'ifeoma.nwosu@kestrelvine.example';
const S = 'samuel.adeyemi@kestrelvine.example';
const D = 'daniel.reyes@northwind-logistics.example';
const P = 'priya.shah@harbourfinch.example';
const L = 'lena.fischer@aldercapital.example';
const K = 'kwame.asante@goldcoastagri.example';

const p = (html: string) => html.split('\n\n').map((x) => `<p>${x.replace(/\n/g, '<br>')}</p>`).join('');

export function buildSeed(now = new Date()): SeedRec[] {
  const out: SeedRec[] = [];
  const add = <T>(seed_key: string, app: AppKey, kind: string, data: T) => { const id = uuid(); out.push({ id, app, kind, seed_key, data }); return id; };
  const today = todayIn(WORK_TZ);
  const mon = mondayOf(today);
  const nextMon = addDays(mon, 7);
  const tue = addDays(nextMon, 1); const wed = addDays(nextMon, 2);
  const at = (date: string, hhmm: string) => zoned(date, hhmm, WORK_TZ);
  const ago = (h: number) => new Date(now.getTime() - h * 3600000).toISOString();

  // ---------------------------------------------------------------- Drive folders
  add<Folder>('va.folder.meetings', 'drive', 'folder', { name: 'Meetings', parent_id: null, colour: '#0054C7' });
  const fBoard = add<Folder>('va.folder.board', 'drive', 'folder', { name: 'Board papers', parent_id: null, colour: '#7C3AED' });
  const fFin = add<Folder>('va.folder.finance', 'drive', 'folder', { name: 'Finance', parent_id: null, colour: '#10B981' });
  const fOps = add<Folder>('va.folder.ops', 'drive', 'folder', { name: 'Operations', parent_id: null, colour: '#F59E0B' });
  const fTravel = add<Folder>('va.folder.travel', 'drive', 'folder', { name: 'Travel', parent_id: fOps, colour: '#F59E0B' });

  // ---------------------------------------------------------------- CRM
  const cNorth = add<Company>('va.co.northwind', 'crm', 'company', { name: 'Northwind Logistics', domain: 'northwind-logistics.example', industry: 'Freight and logistics', size: '201-500', city: 'London', country: 'United Kingdom', tags: ['Partner', 'Priority'], description: 'Cross-border freight operator exploring a West Africa warehousing partnership.' });
  const cHarb = add<Company>('va.co.harbour', 'crm', 'company', { name: 'Harbour & Finch Legal', domain: 'harbourfinch.example', industry: 'Legal services', size: '51-200', city: 'London', country: 'United Kingdom', tags: ['Supplier'], description: 'External counsel for the Northwind joint venture.' });
  const cAlder = add<Company>('va.co.alder', 'crm', 'company', { name: 'Alder Capital', domain: 'aldercapital.example', industry: 'Private equity', size: '11-50', city: 'Berlin', country: 'Germany', tags: ['Investor'], description: 'Minority investor; quarterly reporting relationship.' });
  const cGold = add<Company>('va.co.goldcoast', 'crm', 'company', { name: 'Gold Coast Agri', domain: 'goldcoastagri.example', industry: 'Agriculture', size: '501-1000', city: 'Accra', country: 'Ghana', tags: ['Prospect'], description: 'Cold-chain storage prospect for 2027.' });
  const cLagoon = add<Company>('va.co.lagoon', 'crm', 'company', { name: 'Lagoon Office Interiors', domain: 'lagoonoffice.example', industry: 'Facilities', size: '11-50', city: 'Lagos', country: 'Nigeria', tags: ['Supplier'], description: 'Fit-out contractor for the Victoria Island office move.' });
  const ct = (k: string, c: Contact) => add<Contact>(k, 'crm', 'contact', c);
  const pDaniel = ct('va.ct.daniel', { first: 'Daniel', last: 'Reyes', email: D, phone: '+44 20 0000 0101', title: 'Chief Operating Officer', company_id: cNorth, stage: 'prospect', tags: ['Decision maker'], custom: { 'Time zone': 'Europe/London', 'Preferred contact': 'Email', 'Assistant': 'None' }, source: 'Referral', owner: 'Amara Okafor' });
  ct('va.ct.priya', { first: 'Priya', last: 'Shah', email: P, phone: '+44 20 0000 0202', title: 'Partner', company_id: cHarb, stage: 'customer', tags: ['Legal'], custom: { 'Time zone': 'Europe/London', 'Preferred contact': 'Email' }, source: 'Existing supplier', owner: 'Tunde Bakare' });
  ct('va.ct.lena', { first: 'Lena', last: 'Fischer', email: L, phone: '+49 30 0000 0303', title: 'Head of Partnerships', company_id: cAlder, stage: 'customer', tags: ['Investor relations'], custom: { 'Time zone': 'Europe/Berlin', 'Preferred contact': 'Video call' }, source: 'Investor', owner: 'Amara Okafor' });
  ct('va.ct.kwame', { first: 'Kwame', last: 'Asante', email: K, phone: '+233 30 000 0404', title: 'Chief Executive', company_id: cGold, stage: 'lead', tags: ['Cold chain'], custom: { 'Time zone': 'Africa/Accra', 'Preferred contact': 'Phone' }, source: 'Trade fair', owner: 'Grace Mensah' });
  ct('va.ct.chidi', { first: 'Chidi', last: 'Eze', email: 'chidi.eze@lagoonoffice.example', phone: '+234 1 000 0505', title: 'Project Manager', company_id: cLagoon, stage: 'customer', tags: ['Office move'], custom: { 'Time zone': 'Africa/Lagos', 'Preferred contact': 'Phone' }, source: 'Tender', owner: 'Samuel Adeyemi' });
  ct('va.ct.mei', { first: 'Mei', last: 'Tanaka', email: 'mei.tanaka@northwind-logistics.example', title: 'Partnerships Analyst', company_id: cNorth, stage: 'prospect', tags: [], custom: { 'Time zone': 'Europe/London' }, source: 'Referral', owner: 'Amara Okafor' });
  ct('va.ct.dup', { first: 'Dan', last: 'Reyes', email: 'd.reyes@northwind-logistics.example', title: 'COO', company_id: cNorth, stage: 'lead', tags: ['Imported'], custom: {}, source: 'Business card import', owner: 'Grace Mensah' });
  ct('va.ct.ada', { first: 'Ada', last: 'Obi', email: 'ada.obi@goldcoastagri.example', title: 'Procurement Lead', company_id: cGold, stage: 'lead', tags: [], custom: { 'Time zone': 'Africa/Accra' }, source: 'Trade fair', owner: 'Grace Mensah' });
  ct('va.ct.oliver', { first: 'Oliver', last: 'Grant', email: 'oliver.grant@aldercapital.example', title: 'Associate', company_id: cAlder, stage: 'former_customer', tags: [], custom: {}, source: 'Investor', owner: 'Tunde Bakare' });
  const dl = (k: string, d: Deal) => add<Deal>(k, 'crm', 'deal', d);
  dl('va.deal.northwind', { name: 'Northwind West Africa warehousing', company_id: cNorth, contact_id: pDaniel, value: 420000, currency: 'USD', stage: 'proposal', close_date: addDays(today, 45), pipeline: 'Partnerships' });
  dl('va.deal.goldcoast', { name: 'Gold Coast cold-chain storage', company_id: cGold, value: 180000, currency: 'USD', stage: 'qualify', close_date: addDays(today, 90), pipeline: 'Partnerships' });
  dl('va.deal.alder', { name: 'Alder Capital follow-on round', company_id: cAlder, value: 1500000, currency: 'USD', stage: 'negotiation', close_date: addDays(today, 30), pipeline: 'Partnerships' });
  dl('va.deal.lagoon', { name: 'Office fit-out phase 2', company_id: cLagoon, value: 65000, currency: 'USD', stage: 'won', close_date: addDays(today, -10), pipeline: 'Partnerships' });
  add<Note>('va.note.daniel', 'crm', 'note', { target_id: pDaniel, body: 'Met at the Lagos logistics summit. Wants a decision on the warehousing JV before the end of the quarter. Prefers short, agenda-led meetings.', author: 'Amara Okafor' });

  // ---------------------------------------------------------------- Mail
  const thread = uuid();
  const em = (k: string, e: Omit<Email, 'cc' | 'labels' | 'attachments' | 'starred'> & Partial<Email>) =>
    add<Email>(k, 'mail', 'email', { cc: [], labels: [], attachments: [], starred: false, ...e });
  em('va.mail.request', {
    folder: 'inbox', thread_id: thread, from: { name: 'Amara Okafor', email: A }, to: [ME.email], subject: 'Meeting with Daniel Reyes (Northwind) next week', at: ago(1.2), read: false, starred: true, labels: ['Executive'],
    body: p(`Hi,\n\nPlease set up a 45-minute video meeting with Daniel Reyes, COO at Northwind Logistics (${D}), next week on Tuesday or Wednesday afternoon, between 2pm and 5pm Lagos time. Daniel is in London, so keep it inside his working day.\n\nI have board preparation on Tuesday afternoon and a call with Alder on Wednesday, so please check my calendar before you book anything.\n\nWhen it is booked:\n1. Prepare a short agenda (warehousing JV scope, timeline, next steps) and file it in Drive under Meetings.\n2. Confirm the time with Daniel and copy me on the same thread.\n3. Add the follow-ups to the Northwind Partnership project (send pre-read, prepare cost model) with due dates.\n\nThanks,\nAmara`),
    scenario: { dates: [tue, wed], from: '14:00', to: '17:00', tz: WORK_TZ, minutes: 45, guest_email: D, exec_email: A },
  });
  em('va.mail.board', { folder: 'inbox', thread_id: uuid(), from: { name: 'Tunde Bakare', email: T }, to: [ME.email], cc: [A], subject: 'Q4 board pack: finance section attached', at: ago(3), read: false, labels: ['Board'], body: p('Hi,\n\nThe finance section for the Q4 board pack is ready for formatting. Could you drop it into the board pack outline and flag anything missing by Thursday?\n\nTunde') });
  em('va.mail.travel', { folder: 'inbox', thread_id: uuid(), from: { name: 'Grace Mensah', email: G }, to: [ME.email], subject: 'Accra site visit: travel options', at: ago(20), read: true, labels: ['Travel'], body: p('Morning,\n\nAmara needs to visit the Gold Coast Agri site in Accra in three weeks. Could you start a travel brief (flights, hotel near Airport City, ground transport)? No bookings yet, just options.\n\nGrace') });
  em('va.mail.priya', { folder: 'inbox', thread_id: uuid(), from: { name: 'Priya Shah', email: P }, to: [ME.email], subject: 'NDA for Northwind: signature needed', at: ago(26), read: true, body: p('Hello,\n\nPlease find the mutual NDA for the Northwind discussions. Amara needs to sign before any commercial details are shared.\n\nKind regards,\nPriya Shah\nHarbour & Finch Legal') });
  em('va.mail.lena', { folder: 'inbox', thread_id: uuid(), from: { name: 'Lena Fischer', email: L }, to: [A], cc: [ME.email], subject: 'Quarterly investor update: dates', at: ago(50), read: true, body: p('Dear Amara,\n\nCould we confirm the date for the quarterly investor update? We are flexible in the first half of next month.\n\nBest,\nLena') });
  em('va.mail.office', { folder: 'inbox', thread_id: uuid(), from: { name: 'Samuel Adeyemi', email: S }, to: [ME.email], subject: 'Office move: furniture delivery slots', at: ago(74), read: true, labels: ['Operations'], body: p('Hi,\n\nLagoon Office Interiors have offered two delivery slots for the new furniture. Can you check which works with the team calendar?\n\nSamuel') });
  em('va.mail.sent1', { folder: 'sent', thread_id: uuid(), from: { name: ME.name, email: ME.email }, to: [I], subject: 'Press release draft: final review', at: ago(30), read: true, body: p('Hi Ifeoma,\n\nAmara has approved the press release with two edits (marked). Please send me the final version for the archive.\n\nThanks') });
  em('va.mail.draft1', { folder: 'drafts', thread_id: uuid(), from: { name: ME.name, email: ME.email }, to: [K], subject: 'Site visit in Accra', at: ago(5), read: true, body: p('Dear Mr Asante,\n\nAmara Okafor would like to visit your Accra facility ') });
  add<Template>('va.tpl.confirm', 'mail', 'template', { name: 'Meeting confirmation', subject: 'Confirmed: {{meeting}}', body: p('Dear {{name}},\n\nThis confirms our meeting on {{date}} at {{time}} ({{timezone}}). The video link is in the calendar invitation and the agenda is attached.\n\nKind regards,\nExecutive Assistant to Amara Okafor\nKestrel & Vine Holdings') });
  add<Template>('va.tpl.ack', 'mail', 'template', { name: 'Acknowledge request', subject: 'Re: {{subject}}', body: p('Hi {{name}},\n\nThank you, I have this in hand and will come back to you by end of day.\n\nBest regards') });
  add<Template>('va.tpl.reschedule', 'mail', 'template', { name: 'Reschedule request', subject: 'Rescheduling: {{meeting}}', body: p('Dear {{name}},\n\nUnfortunately we need to move our meeting. Would any of these times suit you?\n\n- \n- \n\nApologies for the inconvenience.') });

  // ---------------------------------------------------------------- Calendar
  const ev = (k: string, e: Omit<CalEvent, 'attendees' | 'busy'> & Partial<CalEvent>) => add<CalEvent>(k, 'calendar', 'event', { attendees: [], busy: true, ...e });
  ev('va.ev.standup', { title: 'Leadership stand-up', start: at(mon, '09:00'), end: at(mon, '09:30'), attendees: [A, T, G, ME.email], recur: { freq: 'weekly', count: 12 }, colour: '#64748B', organiser: G, location: 'Boardroom' });
  ev('va.ev.boardprep', { title: 'Board pack preparation (Amara)', start: at(tue, '14:00'), end: at(tue, '15:30'), attendees: [A, T], colour: '#7C3AED', organiser: A, location: 'MD office' });
  ev('va.ev.alder', { title: 'Alder Capital call', start: at(wed, '15:00'), end: at(wed, '16:00'), attendees: [A, L], colour: '#0891B2', organiser: L, location: 'Video call' });
  ev('va.ev.lunch', { title: 'Lunch with Grace', start: at(wed, '13:00'), end: at(wed, '14:00'), attendees: [A, G], colour: '#10B981', organiser: A });
  ev('va.ev.wedlate', { title: 'Office move walkthrough', start: at(wed, '16:30'), end: at(wed, '17:30'), attendees: [A, S], colour: '#F59E0B', organiser: S, location: 'Victoria Island site' });
  ev('va.ev.tuelate', { title: 'Hold: school pickup (private)', start: at(tue, '16:30'), end: at(tue, '17:30'), attendees: [A], colour: '#94A3B8', organiser: A, description: 'Private. Do not book over.' });
  ev('va.ev.today1', { title: 'Finance review', start: at(today, '11:00'), end: at(today, '12:00'), attendees: [A, T, ME.email], colour: '#0EA5E9', organiser: T, location: 'Boardroom' });
  ev('va.ev.today2', { title: 'Comms sync', start: at(today, '15:00'), end: at(today, '15:30'), attendees: [I, ME.email], colour: '#F59E0B', organiser: I, location: 'Video call' });
  ev('va.ev.focus', { title: 'Focus time', start: at(addDays(mon, 3), '10:00'), end: at(addDays(mon, 3), '12:00'), attendees: [A], busy: false, colour: '#CBD5E1', organiser: A });

  // ---------------------------------------------------------------- Documents and files
  const doc = (k: string, d: Omit<Doc, 'versions' | 'text'> & Partial<Doc>) => add<Doc>(k, 'documents', 'doc', { versions: [], text: d.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), ...d });
  doc('va.doc.boardpack', { title: 'Q4 board pack outline', folder_id: fBoard, template: 'report', html: '<h1>Q4 board pack</h1><h2>1. Managing Director\'s report</h2><p>Highlights of the quarter.</p><h2>2. Finance</h2><p>Awaiting Tunde\'s section.</p><h2>3. Operations</h2><p>Office move, Northwind partnership.</p>' });
  doc('va.doc.travelsop', { title: 'SOP: booking executive travel', folder_id: fTravel, template: 'sop', html: '<h1>SOP: booking executive travel</h1><h2>Purpose</h2><p>How we prepare, approve and book travel for the leadership team.</p><h2>Steps</h2><ol><li>Collect dates, purpose and preferences.</li><li>Prepare three options with total cost.</li><li>Get approval from the Finance Director above USD 2,000.</li><li>Book and file confirmations in Drive.</li></ol>' });
  doc('va.doc.shared', { title: 'Northwind partnership brief (from Grace)', folder_id: null, template: 'report', shared_by: G, permission: 'view', html: '<h1>Northwind partnership brief</h1><p>Northwind wants 12,000 m² of bonded warehousing near Lagos port, phased over 18 months. Key risks: customs clearance times and power reliability.</p>' });
  const file = (k: string, f: DriveFile) => add<DriveFile>(k, 'drive', 'file', f);
  file('va.file.budget', { name: 'Office move budget.csv', mime: 'text/csv', size: 214, folder_id: fFin, permission: 'owner', content: 'Item,Supplier,Amount (USD)\nFurniture,Lagoon Office Interiors,38000\nIT cabling,Lagoon Office Interiors,12500\nRemovals,Swift Movers (fictional),4200\nContingency,,5000\n' });
  file('va.file.contacts', { name: 'Board contact list.txt', mime: 'text/plain', size: 160, folder_id: fBoard, permission: 'owner', content: 'Board of directors (fictional)\nAmara Okafor - Chair and MD\nTunde Bakare - Finance Director\nNkem Ibe - Non-executive\nRuth Coleman - Non-executive\n' });
  file('va.file.nda', { name: 'Northwind mutual NDA (draft).txt', mime: 'text/plain', size: 120, folder_id: null, permission: 'view', shared_by: P, content: 'MUTUAL NON-DISCLOSURE AGREEMENT (DRAFT, FICTIONAL)\nBetween Kestrel & Vine Holdings and Northwind Logistics.\n' });

  // ---------------------------------------------------------------- Projects
  const prNorth = add<Project>('va.project.northwind', 'projects', 'project', { name: 'Northwind Partnership', description: 'Prepare for and support the warehousing joint-venture discussions.', colour: '#2563EB', members: [A, G, ME.email], due: addDays(today, 45), client: 'Northwind Logistics' });
  const prBoard = add<Project>('va.project.board', 'projects', 'project', { name: 'Q4 Board Meeting', description: 'Board pack, logistics and minutes for the quarterly board.', colour: '#7C3AED', members: [A, T, ME.email], due: addDays(today, 21) });
  const prMove = add<Project>('va.project.move', 'projects', 'project', { name: 'Office relocation', description: 'Move the head office to Victoria Island.', colour: '#F59E0B', members: [S, G, ME.email], due: addDays(today, 60) });
  const task = (k: string, t: Omit<Task, 'subtasks' | 'depends_on' | 'comments'> & Partial<Task>) => add<Task>(k, 'projects', 'task', { subtasks: [], depends_on: [], comments: [], ...t });
  const tNda = task('va.task.nda', { title: 'Get NDA signed by Amara', project_id: prNorth, status: 'in_progress', priority: 'high', assignee: ME.email, due: addDays(today, 2), subtasks: [{ id: uuid(), title: 'Print and flag signature pages', done: true }, { id: uuid(), title: 'Return signed copy to Priya', done: false }] });
  task('va.task.datapack', { title: 'Collect Northwind volume data', project_id: prNorth, status: 'todo', priority: 'medium', assignee: G, due: addDays(today, 9), depends_on: [tNda] });
  const tFin = task('va.task.finance', { title: 'Format finance section of board pack', project_id: prBoard, status: 'todo', priority: 'high', assignee: ME.email, due: addDays(today, 3), comments: [{ id: uuid(), author: T, body: 'Section is in your inbox.', at: ago(3) }] });
  task('va.task.venue', { title: 'Book boardroom and catering', project_id: prBoard, status: 'done', priority: 'low', assignee: ME.email, due: addDays(today, -1) });
  task('va.task.minutes', { title: 'Prepare minutes template', project_id: prBoard, status: 'review', priority: 'medium', assignee: ME.email, due: addDays(today, 5), depends_on: [tFin] });
  task('va.task.slots', { title: 'Confirm furniture delivery slot', project_id: prMove, status: 'todo', priority: 'medium', assignee: ME.email, due: addDays(today, 1) });
  task('va.task.it', { title: 'IT cabling sign-off', project_id: prMove, status: 'in_progress', priority: 'high', assignee: S, due: addDays(today, 12) });
  return out;
}
