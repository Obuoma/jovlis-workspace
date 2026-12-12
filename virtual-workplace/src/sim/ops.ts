/**
 * Student operations shared by the application screens and the automated scenario tests, so the
 * tests exercise exactly what a student's clicks do.
 */
import type { Change, Rec, WorkplaceStore } from '../workplace/store';
import type { Company, Contact, Deal, Lifecycle, Note, Task } from '../workplace/model';
import { parseCsv } from '../workplace/kit';
import { importFingerprint } from '../safety/dataset';
import { phoneKey } from '../safety/guard';
import type { ImportCheck } from '../workplace/store';
import { duplicateGroups, EMAIL_RE } from './quality';
export { duplicateGroups };
import { simHooks } from './hooks';
import type { SimEngine } from './engine';
import type { SuppressionEntry } from './types';

export const CORE_FIELDS = [['first', 'First name'], ['last', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['title', 'Job title'], ['company', 'Company'], ['stage', 'Lifecycle stage'], ['tags', 'Tags']] as const;
export type FieldKey = (typeof CORE_FIELDS)[number][0];

export function guessMapping(header: string[]): Record<string, number> {
  const h = header.map((x) => x.toLowerCase().trim());
  const out: Record<string, number> = {};
  CORE_FIELDS.forEach(([k, label]) => { const i = h.findIndex((x) => x === label.toLowerCase() || x === k || x.includes(label.toLowerCase().split(' ')[0])); if (i >= 0 && !Object.values(out).includes(i)) out[k] = i; });
  return out;
}

export interface ImportResult { ok: boolean; created: number; companies: number; skipped: number; reasons: string[]; message: string; dataset?: ImportCheck | null }

/** CSV import: skips invalid syntax and emails already in the CRM, creates companies, keeps unmapped columns as custom fields. */
export async function importCsv(ws: WorkplaceStore, text: string, o: { map?: Record<string, number>; customFields?: boolean; owner?: string; fileName?: string } = {}): Promise<ImportResult> {
  const rows = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  if (rows.length < 2) return { ok: false, created: 0, companies: 0, skipped: 0, reasons: [], message: 'The file has no data rows.' };
  const header = rows[0];
  const map = o.map ?? guessMapping(header);
  if (map.email === undefined) return { ok: false, created: 0, companies: 0, skipped: 0, reasons: [], message: 'Map a column to Email first.' };
  const mapped = new Set(Object.values(map));
  const extra = (o.customFields ?? true) ? header.map((h, i) => ({ h: h.trim(), i })).filter((x) => !mapped.has(x.i) && x.h) : [];
  const existing = new Set(ws.list<Contact>('contact').map((c) => c.data.email.toLowerCase()));
  const companies = ws.list<Company>('company');
  const changes: Change[] = []; let skipped = 0; const reasons: string[] = [];
  const newCompanies = new Map<string, string>();
  for (const [n, r] of rows.slice(1).entries()) {
    const get = (k: string) => (map[k] !== undefined ? (r[map[k]] ?? '').trim() : '');
    const email = get('email');
    if (!EMAIL_RE.test(email)) { skipped++; reasons.push(`Row ${n + 2}: invalid or missing email${email ? ` ("${email}")` : ''}`); continue; }
    if (existing.has(email.toLowerCase())) { skipped++; reasons.push(`Row ${n + 2}: ${email} already exists`); continue; }
    existing.add(email.toLowerCase());
    const custom: Record<string, string> = {};
    for (const x of extra) { const v = (r[x.i] ?? '').trim(); if (v) custom[x.h] = v; }
    const coName = get('company');
    let company_id: string | null = null;
    if (coName) {
      company_id = companies.find((c) => c.data.name.toLowerCase() === coName.toLowerCase())?.id ?? newCompanies.get(coName.toLowerCase()) ?? null;
      if (!company_id) {
        const c = ws.draft<Company>('crm', 'company', { name: coName, domain: email.split('@')[1] ?? '', industry: custom.Industry ?? '', size: custom.Employees ?? '', city: '', country: custom.Country ?? '', tags: ['Imported'] });
        changes.push(c); newCompanies.set(coName.toLowerCase(), c.id); company_id = c.id;
      }
    }
    const stageRaw = get('stage').toLowerCase().trim().replace(/\s+/g, '_');
    changes.push(ws.draft<Contact>('crm', 'contact', { first: get('first'), last: get('last'), email, phone: get('phone'), title: get('title'), company_id, stage: (['lead', 'prospect', 'customer', 'former_customer'].includes(stageRaw) ? stageRaw : 'lead') as Lifecycle, tags: [...new Set(['Imported', ...get('tags').split(/[;|]/).map((x) => x.trim()).filter(Boolean)])], custom, source: 'CSV import', owner: o.owner ?? 'You' }));
  }
  const created = changes.filter((c) => c.kind === 'contact').length;
  // import history in the approved dataset registry (the guard checks the row data itself on save)
  const body = rows.slice(1);
  const emails = body.map((r) => (map.email !== undefined ? (r[map.email] ?? '').trim() : '')).filter(Boolean);
  const phones = map.phone !== undefined ? body.map((r) => (r[map.phone!] ?? '').trim()).filter(Boolean) : [];
  const chk = await ws.backend.datasetImport(ws.workspace.id, o.fileName ?? 'import.csv', await importFingerprint(emails, phones), emails, [...new Set(phones.map(phoneKey))]).catch(() => null);
  const dataset = chk && chk.ok ? chk : null;
  const ok = changes.length ? await ws.saveMany(changes, [{ app: 'crm', type: 'crm.imported', summary: `Imported ${created} contacts from CSV (${skipped} skipped)`, payload: { created, skipped, custom_fields: extra.map((x) => x.h) } }]) : true;
  if (ok && created) simHooks.contactsImported?.(created);
  return { ok, dataset, created, companies: newCompanies.size, skipped, reasons, message: ok ? `${created} contact${created === 1 ? '' : 's'} imported${newCompanies.size ? `, ${newCompanies.size} new compan${newCompanies.size === 1 ? 'y' : 'ies'}` : ''}. ${skipped} skipped.` : ws.error?.message ?? 'Import failed.' };
}

const PERSONAL = /@(gmail|yahoo|hotmail|outlook|mailbox|icloud)\./i;
/** The record to keep: a work address, then the most filled-in fields. */
export function pickPrimary(g: Rec<Contact>[]): Rec<Contact> {
  const score = (c: Rec<Contact>) => (PERSONAL.test(c.data.email) ? 0 : 100) + (c.data.email === c.data.email.toLowerCase() ? 5 : 0) + [c.data.phone, c.data.title, c.data.company_id, c.data.first.length > 3 ? 'x' : ''].filter(Boolean).length + Object.keys(c.data.custom ?? {}).length * 0.1;
  return [...g].sort((a, b) => score(b) - score(a))[0];
}

/** Merge contacts into the primary: union tags and custom fields, re-point notes, deals and tasks, then delete the others. */
export function mergeChanges(ws: WorkplaceStore, primary: Rec<Contact>, others: Rec<Contact>[]): Change[] {
  const data: Contact = { ...primary.data, tags: [...new Set([primary.data.tags, ...others.map((o) => o.data.tags)].flat())], custom: Object.assign({}, ...others.map((o) => o.data.custom).reverse(), primary.data.custom) };
  for (const o of others) { if (!data.phone && o.data.phone) data.phone = o.data.phone; if (!data.title && o.data.title) data.title = o.data.title; if (data.first.length < o.data.first.length && o.data.first.toLowerCase().startsWith(data.first.toLowerCase())) data.first = o.data.first; }
  const ids = new Set(others.map((o) => o.id));
  const changes: Change[] = [ws.patch(primary, data)];
  ws.list<Note>('note', (n) => ids.has(n.data.target_id)).forEach((n) => changes.push(ws.patch(n, { target_id: primary.id })));
  ws.list<Deal>('deal', (d) => !!d.data.contact_id && ids.has(d.data.contact_id)).forEach((d) => changes.push(ws.patch(d, { contact_id: primary.id })));
  ws.list<Task>('task', (t) => !!t.data.contact_id && ids.has(t.data.contact_id)).forEach((t) => changes.push(ws.patch(t, { contact_id: primary.id })));
  others.forEach((o) => changes.push(ws.remove(o)));
  return changes;
}

export async function mergeAll(ws: WorkplaceStore): Promise<{ ok: boolean; groups: number; removed: number }> {
  const groups = duplicateGroups(ws.list<Contact>('contact'));
  const changes: Change[] = []; let removed = 0;
  for (const g of groups) { const p = pickPrimary(g); const others = g.filter((x) => x.id !== p.id); removed += others.length; changes.push(...mergeChanges(ws, p, others)); }
  const ok = changes.length ? await ws.saveMany(changes, [{ app: 'crm', type: 'crm.merged', summary: `Merged ${groups.length} duplicate groups (${removed} records removed)` }]) : true;
  return { ok, groups: groups.length, removed };
}

/** Suppression list import from a CSV with an Email column. */
export async function suppressFromCsv(engine: SimEngine, text: string, source = 'Imported list') {
  const rows = parseCsv(text); const h = rows[0]?.map((x) => x.toLowerCase().trim()) ?? [];
  const ei = h.findIndex((x) => x.includes('email')); if (ei < 0) return { ok: false, added: 0 };
  const entries: Omit<SuppressionEntry, 'at'>[] = rows.slice(1).map((r) => (r[ei] ?? '').trim()).filter((e) => EMAIL_RE.test(e)).map((email) => ({ email, reason: 'unsubscribed', source }));
  return engine.suppress(entries);
}
/** Contacts whose Consent column says they opted out. */
export function consentOptOuts(ws: WorkplaceStore) { return ws.list<Contact>('contact').filter((c) => /unsub|do not/i.test(c.data.custom?.Consent ?? '')); }
export async function suppressOptOuts(engine: SimEngine) {
  return engine.suppress(consentOptOuts(engine.ws).map((c) => ({ email: c.data.email, reason: 'do_not_contact' as const, source: 'Consent field' })));
}
