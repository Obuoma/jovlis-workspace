/** Data-quality analysis of CRM contacts, used by the CRM Data Quality tools, coaching and assessment. */
import type { Contact } from '../workplace/model';
import type { Rec } from '../workplace/store';
import { normalisePhone } from './world';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164 = /^\+\d{10,15}$/;

/** Same email (any case), or same first initial + last name at the same company. */
export function duplicateGroups<T extends Contact>(contacts: Rec<T>[]): Rec<T>[][] {
  const parent = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  contacts.forEach((c) => parent.set(c.id, c.id));
  const by = new Map<string, string>();
  for (const c of contacts) {
    const keys = [`e:${c.data.email.toLowerCase().trim()}`];
    if (c.data.company_id) keys.push(`n:${c.data.first.trim()[0]?.toLowerCase()}|${c.data.last.trim().toLowerCase()}|${c.data.company_id}`);
    for (const k of keys) { const o = by.get(k); if (o) parent.set(find(o), find(c.id)); else by.set(k, c.id); }
  }
  const groups = new Map<string, Rec<T>[]>();
  for (const c of contacts) groups.set(find(c.id), [...(groups.get(find(c.id)) ?? []), c]);
  return [...groups.values()].filter((g) => g.length > 1);
}

export const properCase = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_m, a, b) => a + b.toUpperCase()).replace(/\bVan Der\b/g, 'van der');
export const nameNeedsFix = (s: string) => !!s && (s !== s.trim() || /\s{2,}/.test(s) || s === s.toUpperCase() && /[A-Z]{3,}/.test(s) || (/^[a-z]/.test(s.trim()) && !/^(van|von|de|da|der|du|le|la|di|del|dos|das)\b/.test(s.trim())));

export interface QualityReport {
  total: number; duplicates: number; duplicateGroups: number; badEmail: number; unverified: number; invalidKept: number;
  phoneNotE164: number; nameFormat: number; missingTitle: number; missingCompany: number; customers: number; dnc: number;
  score: number; issues: { key: string; label: string; count: number; fix: string }[];
}

export function qualityReport(contacts: Rec<Contact>[], suppressed: (email: string) => boolean): QualityReport {
  const groups = duplicateGroups(contacts);
  const dup = groups.reduce((s, g) => s + g.length - 1, 0);
  const badEmail = contacts.filter((c) => !EMAIL_RE.test(c.data.email)).length;
  const status = (c: Rec<Contact>) => (c.data.custom?.['Email status'] ?? '').toLowerCase();
  const unverified = contacts.filter((c) => !status(c)).length;
  const invalidKept = contacts.filter((c) => status(c) === 'invalid' && !c.data.tags.some((t) => /invalid/i.test(t))).length;
  const phoneNotE164 = contacts.filter((c) => c.data.phone && !E164.test(c.data.phone)).length;
  const nameFormat = contacts.filter((c) => nameNeedsFix(c.data.first) || nameNeedsFix(c.data.last)).length;
  const missingTitle = contacts.filter((c) => !c.data.title?.trim()).length;
  const missingCompany = contacts.filter((c) => !c.data.company_id).length;
  const customers = contacts.filter((c) => c.data.stage === 'customer').length;
  const consent = (c: Rec<Contact>) => (c.data.custom?.Consent ?? '').toLowerCase();
  const dnc = contacts.filter((c) => /unsub|do not/.test(consent(c)) && !suppressed(c.data.email)).length;
  const issues = [
    { key: 'duplicates', label: 'Duplicate contacts', count: dup, fix: 'Review each group in Duplicates and merge into the best record.' },
    { key: 'unverified', label: 'Emails not verified', count: unverified, fix: 'Run Verify emails. Invalid addresses bounce and damage your sending reputation.' },
    { key: 'invalid_kept', label: 'Invalid emails still active', count: invalidKept, fix: 'Tag invalid addresses "Invalid email" (or delete them) and keep them out of segments.' },
    { key: 'phone', label: 'Phone numbers not in international format', count: phoneNotE164, fix: 'Use Standardise phones to convert to +country format.' },
    { key: 'names', label: 'Names with wrong capitalisation or spaces', count: nameFormat, fix: 'Use Fix name formatting. Badly formatted names show in every personalised email.' },
    { key: 'customers', label: 'Leads marked as Customer', count: customers, fix: 'None of the imported leads are customers yet. Change their lifecycle stage to Lead.' },
    { key: 'dnc', label: 'Opted-out contacts not suppressed', count: dnc, fix: 'Add contacts whose Consent says Unsubscribed or Do not contact to the suppression list.' },
    { key: 'missing_title', label: 'Missing job title', count: missingTitle, fix: 'Missing titles make role-based segments miss people. Leave blank if unknown; do not guess.' },
  ].filter((x) => x.count > 0);
  const n = Math.max(1, contacts.length);
  const score = Math.max(0, Math.round(100 - ((dup + unverified * 0.3 + invalidKept + phoneNotE164 * 0.3 + nameFormat * 0.5 + customers + dnc * 2) / n) * 100));
  return { total: contacts.length, duplicates: dup, duplicateGroups: groups.length, badEmail, unverified, invalidKept, phoneNotE164, nameFormat, missingTitle, missingCompany, customers, dnc, score, issues };
}

export function standardisePhone(c: Contact): string | undefined {
  if (!c.phone) return c.phone;
  return normalisePhone(c.phone, c.custom?.Country) ?? c.phone;
}
