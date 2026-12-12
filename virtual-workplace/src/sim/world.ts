/**
 * Synthetic business world: fictional prospects with behavioural profiles, and the CSV export a student
 * imports. The SAME number of each data-quality problem is seeded for every seed (equivalent difficulty);
 * the seed only decides which people, which rows and which details. All domains end in .example.
 */
import { rng, type Rng } from './rng';
import type { Authority, MailboxTruth, Objection, Persona, Personality, Seniority } from './types';

export const SELLER = {
  company: 'Lumenstack', product: 'LumenFlow', domain: 'lumenstack.example',
  pitch: 'LumenFlow automates dispatch, delivery tracking and operations reporting for logistics, wholesale and manufacturing teams.',
  manager: { name: 'Folake Adebayo', email: 'folake.adebayo@lumenstack.example', title: 'Head of Sales' },
  rep: { name: 'Lumenstack Sales Team', email: 'sales@outreach.lumenstack.example' },
};

/** The ideal customer profile the manager gives the student. */
export const ICP = {
  industries: ['Logistics', 'Wholesale distribution', 'Manufacturing'],
  minEmployees: 50, maxEmployees: 1000,
  countries: ['Nigeria', 'Ghana', 'Kenya', 'South Africa', 'United Kingdom'],
  seniority: ['manager', 'director', 'c_level'] as Seniority[],
};

/** Business needs a prospect may have, with words that show a message is relevant to them. */
export const NEEDS: Record<string, { label: string; words: string[] }> = {
  dispatch: { label: 'manual dispatch planning', words: ['dispatch', 'route', 'routing', 'scheduling drivers', 'planning'] },
  tracking: { label: 'customers asking where their delivery is', words: ['tracking', 'track', 'where is my', 'delivery status', 'visibility', 'eta'] },
  reporting: { label: 'hours spent building weekly reports', words: ['report', 'reporting', 'dashboard', 'spreadsheet', 'kpi'] },
  inventory: { label: 'stock levels that never match the system', words: ['inventory', 'stock', 'warehouse', 'stock levels'] },
  invoicing: { label: 'slow proof-of-delivery and invoicing', words: ['invoice', 'invoicing', 'proof of delivery', 'pod', 'billing'] },
  delays: { label: 'late deliveries and missed slots', words: ['delay', 'late', 'on-time', 'on time', 'missed'] },
};

const FIRST = ['Adaeze', 'Chinedu', 'Kemi', 'Tunde', 'Ngozi', 'Emeka', 'Funmi', 'Ibrahim', 'Zainab', 'Kwabena', 'Akosua', 'Kofi', 'Ama', 'Yaw', 'Wanjiru', 'Otieno', 'Achieng', 'Kamau', 'Thandiwe', 'Sipho', 'Lerato', 'Pieter', 'Naledi', 'Oliver', 'Hannah', 'James', 'Priya', 'Arjun', 'Sophie', 'Daniel', 'Grace', 'Michael', 'Fatima', 'Samuel', 'Rachel', 'Tobi', 'Ifeoma', 'Musa', 'Esi', 'Brian', 'Chloe', 'Kareem', 'Lindiwe', 'Joseph', 'Abena', 'Olumide', 'Halima', 'Nkechi', 'David', 'Amara'];
const LAST = ['Okonkwo', 'Adeyemi', 'Balogun', 'Eze', 'Nwachukwu', 'Bello', 'Mensah', 'Owusu', 'Asante', 'Boateng', 'Kariuki', 'Odhiambo', 'Mwangi', 'Njoroge', 'Dlamini', 'Nkosi', 'van der Merwe', 'Mokoena', 'Smith', 'Patel', 'Clarke', 'Hughes', 'Shah', 'Okafor', 'Ibe', 'Danjuma', 'Appiah', 'Otieno', 'Khumalo', 'Ward', 'Bennett', 'Ogunleye', 'Afolabi', 'Mutua', 'Achebe', 'Ndlovu'];
const ADJ = ['Swift', 'Harbour', 'Northgate', 'Crestline', 'Bluewater', 'Savanna', 'Ironbridge', 'Meridian', 'Kilimanjaro', 'Atlas', 'Redwood', 'Lagoon', 'Summit', 'Coastal', 'Granite', 'Sterling', 'Highveld', 'Volta', 'Riverside', 'Sahel', 'Cedar', 'Pinnacle', 'Orchid', 'Delta'];
const NOUN: Record<string, string[]> = {
  Logistics: ['Freight', 'Haulage', 'Logistics', 'Couriers', 'Transport'],
  'Wholesale distribution': ['Distributors', 'Wholesale', 'Supply Co', 'Trading'],
  Manufacturing: ['Manufacturing', 'Packaging', 'Foods', 'Plastics', 'Industries'],
  'Fashion retail': ['Boutique', 'Fashion House', 'Apparel'],
  Hospitality: ['Hotels', 'Suites', 'Lodge'],
  Education: ['Academy', 'Learning', 'School'],
  'Marketing agency': ['Creative', 'Media', 'Studio'],
};
const COUNTRY: Record<string, { tz: string; phone: (r: Rng) => string[] }> = {
  Nigeria: { tz: 'Africa/Lagos', phone: (r) => { const n = `80${r.int(1, 9)}${r.int(1000000, 9999999)}`; return [`+234${n}`, `0${n}`, `+234 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`, `234-${n}`]; } },
  Ghana: { tz: 'Africa/Accra', phone: (r) => { const n = `2${r.int(0, 9)}${r.int(1000000, 9999999)}`; return [`+233${n}`, `0${n}`, `+233 ${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}`, `(0${n.slice(0, 2)}) ${n.slice(2)}`]; } },
  Kenya: { tz: 'Africa/Nairobi', phone: (r) => { const n = `7${r.int(10, 99)}${r.int(100000, 999999)}`; return [`+254${n}`, `0${n}`, `+254 ${n.slice(0, 3)} ${n.slice(3)}`, `254${n}`]; } },
  'South Africa': { tz: 'Africa/Johannesburg', phone: (r) => { const n = `8${r.int(1, 4)}${r.int(1000000, 9999999)}`; return [`+27${n}`, `0${n}`, `+27 ${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}`, `27-${n}`]; } },
  'United Kingdom': { tz: 'Europe/London', phone: (r) => { const n = `7${r.int(100, 999)}${r.int(100000, 999999)}`; return [`+44${n}`, `0${n}`, `+44 ${n.slice(0, 4)} ${n.slice(4)}`, `(0)${n}`]; } },
  'United States': { tz: 'America/New_York', phone: (r) => { const n = `${r.int(201, 989)}${r.int(2000000, 9999999)}`; return [`+1${n}`, `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`, `${n}`]; } },
};
const TITLES: Record<Seniority, string[]> = {
  staff: ['Operations Assistant', 'Dispatcher', 'Logistics Coordinator', 'Intern', 'Customer Service Officer'],
  manager: ['Operations Manager', 'Fleet Manager', 'Warehouse Manager', 'Supply Chain Manager', 'Distribution Manager'],
  director: ['Head of Operations', 'Director of Logistics', 'Supply Chain Director', 'Head of Distribution'],
  c_level: ['Chief Operating Officer', 'Managing Director', 'Chief Executive Officer', 'Founder & CEO'],
};
const PROVIDERS = ['RouteMate', 'FleetDesk', 'ShipSmart', 'TrackPoint', 'spreadsheets', 'an in-house system'];
const SOURCES = ['Logistics Expo 2026', 'Website download', 'Partner referral', 'LinkedIn event', 'Purchased list'];

/** Number of each problem in a dataset of n rows (same counts for every seed). */
export function issueCounts(n: number) {
  const k = (x: number) => Math.max(1, Math.round((x * n) / 150));
  return { exactDup: k(4), fuzzyDup: k(8), badSyntax: k(5), deadMailbox: k(8), role: k(4), missing: k(10), wrongStage: k(5), formatting: k(10), dnc: k(6), ooo: k(6), wrongContact: k(4) };
}

const slug = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const emailLocal = (f: string, l: string, style: number) => {
  const a = f.toLowerCase().replace(/[^a-z]/g, ''); const b = l.toLowerCase().replace(/[^a-z]/g, '');
  return style === 0 ? `${a}.${b}` : style === 1 ? `${a[0]}${b}` : style === 2 ? `${a}` : `${a}_${b}`;
};

export interface Dataset { personas: Persona[]; csv: string; rows: string[][]; counts: ReturnType<typeof issueCounts>; suppressionCsv: string }

export const CSV_HEADER = ['First name', 'Last name', 'Email', 'Phone', 'Job title', 'Company', 'Industry', 'Employees', 'Country', 'Lifecycle stage', 'Consent', 'Lead source', 'Notes'];

export function generateDataset(seed: string, n = 150, startIso = new Date().toISOString()): Dataset {
  const r = rng(seed, 'dataset');
  const usedEmails = new Set<string>();
  const companies: { name: string; domain: string; industry: string; employees: number; country: string }[] = [];
  const icpInd = ICP.industries; const offInd = ['Fashion retail', 'Hospitality', 'Education', 'Marketing agency'];
  const nCompanies = Math.round(n / 2.2);
  for (let i = 0; i < nCompanies; i++) {
    const inIcp = r.chance(0.72);
    const industry = inIcp ? r.pick(icpInd) : r.pick(offInd);
    let name = `${r.pick(ADJ)} ${r.pick(NOUN[industry])}`;
    while (companies.some((c) => c.name === name)) name = `${r.pick(ADJ)} ${r.pick(NOUN[industry])}`;
    const country = r.chance(0.9) ? r.pick(ICP.countries) : 'United States';
    const employees = inIcp && r.chance(0.85) ? r.pick([60, 85, 120, 180, 240, 320, 450, 600, 850]) : r.pick([4, 8, 15, 25, 1500, 4000]);
    companies.push({ name, domain: `${slug(name)}.example`, industry, employees, country });
  }

  const personas: Persona[] = [];
  for (let i = 0; i < n; i++) {
    const co = companies[i % companies.length];
    const first = r.pick(FIRST); const last = r.pick(LAST);
    const seniority: Seniority = r.weighted<Seniority>({ staff: 2, manager: 4, director: 2.5, c_level: 1.5 });
    const title = r.pick(TITLES[seniority]);
    let local = emailLocal(first, last, r.int(0, 3));
    while (usedEmails.has(`${local}@${co.domain}`)) local = `${local}${r.int(2, 9)}`;
    const email = `${local}@${co.domain}`; usedEmails.add(email);
    const authority: Authority = seniority === 'c_level' || (seniority === 'director' && r.chance(0.6)) ? 'decision_maker' : seniority === 'staff' ? 'none' : 'influencer';
    const needs = r.shuffle(Object.keys(NEEDS)).slice(0, r.int(1, 3));
    const objections = r.shuffle<Objection>(['pricing', 'existing_supplier', 'timing', 'authority']).slice(0, r.int(0, 2));
    const icpFit = fitScore(co.industry, co.employees, co.country, seniority);
    const tz = COUNTRY[co.country].tz;
    personas.push({
      lead_id: `L${String(i + 1).padStart(4, '0')}`, first, last, true_email: email, aliases: [],
      company: co.name, domain: co.domain, industry: co.industry, employees: co.employees, country: co.country, tz,
      title, seniority, authority, budget: co.employees >= 300 ? 'high' : co.employees >= 80 ? r.pick(['mid', 'high'] as const) : r.pick(['low', 'mid'] as const),
      needs, current_provider: r.chance(0.55) ? r.pick(PROVIDERS) : null,
      intent: Math.round((icpFit * 0.6 + r.next() * 0.4) * 100) / 100,
      preference: r.weighted({ email: 5, video: 3, phone: 2 }),
      availability: { days: r.chance(0.8) ? [1, 2, 3, 4, 5] : [2, 3, 4], from: r.pick(['09:00', '10:00', '11:00']), to: r.pick(['15:00', '16:00', '17:00']) },
      responsiveness: Math.round((0.25 + r.next() * 0.6) * 100) / 100,
      personality: r.pick<Personality>(['direct', 'analytical', 'friendly', 'sceptical', 'busy']),
      objections, ooo_until: null, do_not_contact: false, mailbox: 'valid' as MailboxTruth, wrong_contact: false, referral: null,
      icp_fit: icpFit, issues: [],
      state: { status: 'new', satisfaction: 60, turns: 0, last_intent: null, open_question: null, awaiting_reply_since: null, sends: 0, last_sent_at: null, history: [], meeting_event_id: null, thread_id: null },
    });
  }

  // ---- seed the problems: fixed counts, rows chosen by the seed
  const c = issueCounts(n);
  const order = r.shuffle(personas.map((_, i) => i));
  let cursor = 0;
  const take = (k: number) => { const out = order.slice(cursor, cursor + k); cursor += k; return out.map((i) => personas[i]); };
  const ooo = take(c.ooo); ooo.forEach((p) => { p.ooo_until = new Date(new Date(startIso).getTime() + r.int(3, 9) * 86400000).toISOString(); p.issues.push('out_of_office'); });
  const dnc = take(c.dnc); dnc.forEach((p) => { p.do_not_contact = true; p.issues.push('do_not_contact'); });
  const dead = take(c.deadMailbox); dead.forEach((p) => { p.mailbox = 'invalid'; p.issues.push('invalid_mailbox'); });
  const role = take(c.role); role.forEach((p) => { p.mailbox = 'role'; p.true_email = `${r.pick(['info', 'sales', 'enquiries', 'admin'])}@${p.domain}`; p.first = r.pick(['Info', 'Sales', 'Admin']); p.last = 'Team'; p.title = ''; p.issues.push('role_address'); });
  const wrong = take(c.wrongContact); wrong.forEach((p) => {
    p.wrong_contact = true; p.issues.push('wrong_contact');
    const f = r.pick(FIRST); const l = r.pick(LAST);
    p.referral = { first: f, last: l, email: `${emailLocal(f, l, 0)}@${p.domain}`, title: r.pick(TITLES.director) };
  });

  // ---- CSV rows
  const rows: string[][] = [];
  const rowFor = (p: Persona) => {
    const phones = COUNTRY[p.country].phone(rng(seed, 'phone', p.lead_id));
    const stage = rng(seed, 'stage', p.lead_id).pick(['Lead', 'lead', 'Prospect', 'LEAD', 'Lead ', 'MQL']);
    const note = p.needs.length && rng(seed, 'note', p.lead_id).chance(0.45) ? rng(seed, 'note2', p.lead_id).pick([
      `Mentioned ${NEEDS[p.needs[0]].label} at the expo`, `Downloaded the guide on ${NEEDS[p.needs[0]].label}`, `Currently uses ${p.current_provider ?? 'spreadsheets'}`]) : '';
    return [p.first, p.last, p.true_email, rng(seed, 'pf', p.lead_id).pick(phones), p.title, p.company, p.industry, String(p.employees), p.country, stage, p.do_not_contact ? rng(seed, 'dnc', p.lead_id).pick(['Unsubscribed', 'Do not contact']) : 'Opted in', rng(seed, 'src', p.lead_id).pick(SOURCES), note];
  };
  for (const p of personas) rows.push(rowFor(p));

  const rowOf = (p: Persona) => rows[personas.indexOf(p)];
  take(c.missing).forEach((p) => { const row = rowOf(p); const k = rng(seed, 'miss', p.lead_id).pick([4, 5, 8, 3]); row[k] = ''; p.issues.push(`missing_${CSV_HEADER[k].toLowerCase().replace(/ /g, '_')}`); });
  take(c.wrongStage).forEach((p) => { rowOf(p)[9] = 'Customer'; p.issues.push('wrong_stage'); });
  take(c.formatting).forEach((p) => {
    const row = rowOf(p); const kind = rng(seed, 'fmt', p.lead_id).int(0, 2);
    if (kind === 0) { row[0] = row[0].toUpperCase(); row[1] = row[1].toUpperCase(); } else if (kind === 1) { row[0] = row[0].toLowerCase(); row[1] = row[1].toLowerCase(); } else { row[0] = ` ${row[0]}  `; row[5] = `${row[5]} `; }
    p.issues.push('formatting');
  });
  const syntaxVictims = take(c.badSyntax);
  syntaxVictims.forEach((p, i) => { const row = rowOf(p); row[2] = [row[2].replace('@', ''), row[2].replace('.example', ''), row[2].replace('@', '@@'), row[2].replace('.', ','), `${row[2]} `.replace('@', ' at ')][i % 5]; p.issues.push('bad_email_syntax'); });

  // duplicates: exact (same email, different case) and fuzzy (same person, personal address or short name)
  const extra: string[][] = [];
  take(c.exactDup).forEach((p) => { const row = [...rowOf(p)]; row[2] = row[2].toUpperCase(); row[11] = 'Website download'; extra.push(row); p.issues.push('exact_duplicate'); });
  take(c.fuzzyDup).forEach((p) => {
    const row = [...rowOf(p)];
    const k = rng(seed, 'fz', p.lead_id).int(0, 1);
    if (k === 0) row[2] = `${emailLocal(p.first, p.last, 0)}${rng(seed, 'fz2', p.lead_id).int(10, 99)}@mailbox.example`;
    else { row[0] = p.first.slice(0, Math.max(3, p.first.length - 2)); row[2] = `${p.first[0].toLowerCase()}.${p.last.toLowerCase().replace(/[^a-z]/g, '')}@${p.domain}`; }
    row[3] = ''; extra.push(row); p.issues.push('fuzzy_duplicate'); p.aliases.push(row[2].toLowerCase());
  });
  const all = [...rows];
  const ins = rng(seed, 'ins');
  for (const e of extra) all.splice(ins.int(1, all.length), 0, e);
  const csv = [CSV_HEADER, ...all].map((row) => row.map(csvCell).join(',')).join('\n') + '\n';
  const supp = r.shuffle(personas.filter((p) => !p.do_not_contact && p.mailbox === 'valid')).slice(0, Math.max(1, Math.round(n / 50)));
  supp.forEach((p) => p.issues.push('on_suppression_list'));
  const suppressionCsv = ['Email,Reason,Date', ...dnc.map((p) => `${p.true_email},Unsubscribed,2026-09-14`), ...supp.map((p) => `${p.true_email},Unsubscribed,2026-11-02`)].join('\n') + '\n';
  return { personas, csv, rows: [CSV_HEADER, ...all], counts: c, suppressionCsv };
}

export function fitScore(industry: string, employees: number, country: string, seniority: Seniority) {
  let s = 0;
  if (ICP.industries.includes(industry)) s += 0.4;
  if (employees >= ICP.minEmployees && employees <= ICP.maxEmployees) s += 0.25;
  if (ICP.countries.includes(country)) s += 0.15;
  if (ICP.seniority.includes(seniority)) s += 0.2;
  return Math.round(s * 100) / 100;
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** Simulated email verification result for an address, from the hidden truth (like a verification API). */
export function verifyAddress(email: string, personas: Persona[]): 'valid' | 'invalid' | 'risky' | 'unknown' {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'invalid';
  const p = personas.find((x) => x.true_email.toLowerCase() === e || x.aliases.includes(e));
  if (!p) return 'unknown';
  if (p.mailbox === 'invalid') return 'invalid';
  if (p.mailbox === 'role' || p.mailbox === 'catch_all') return 'risky';
  return 'valid';
}

/** Normalise a phone number to E.164 for the contact's country, or null when it cannot be read. */
export function normalisePhone(raw: string, country?: string): string | null {
  const d = raw.replace(/[^\d+]/g, '');
  if (!d) return null;
  const cc: Record<string, string> = { Nigeria: '234', Ghana: '233', Kenya: '254', 'South Africa': '27', 'United Kingdom': '44', 'United States': '1' };
  if (d.startsWith('+')) return d.length >= 11 ? d : null;
  const code = country ? cc[country] : undefined;
  for (const c of Object.values(cc)) if (d.startsWith(c) && d.length >= c.length + 9) return `+${d}`;
  if (code && d.startsWith('0')) return `+${code}${d.slice(1)}`;
  if (code && d.length >= 9) return `+${code}${d}`;
  return null;
}
