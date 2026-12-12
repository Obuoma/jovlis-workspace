/**
 * Email template studio engine: recipient-specific rendering and quality checks.
 *
 * Variables:   {{first_name}}  {{last_name}}  {{company}}  {{title}}  {{industry}}  {{country}}
 *              {{custom.Field name}}  {{sender_name}}  {{unsubscribe_link}}  {{meeting_link}}
 * Fallbacks:   {{first_name|there}}
 * Conditions:  {{#if industry = Logistics}} ... {{else}} ... {{/if}}   ({{#if title}} tests "has a value")
 *
 * The checks teach meaningful, relevant personalisation. They never reward randomising words to get past
 * filters: repeated generic content is flagged because it is irrelevant to the reader, not because
 * identical templates are "spam" by themselves.
 */
import type { Contact } from '../workplace/model';
import { NEEDS, SELLER } from './world';
import type { EmailTemplate, TemplateVariant } from './types';

export interface RenderCtx { contact: Contact; company?: { name: string; industry?: string; country?: string } | null; sender?: string }
export interface Rendered { subject: string; preview: string; body: string; missing: string[]; unresolved: string[] }

const VAR = /\{\{\s*([^{}#/|]+?)\s*(?:\|\s*([^{}]*?)\s*)?\}\}/g;
const KNOWN = new Set(['first_name', 'last_name', 'company', 'title', 'industry', 'country', 'sender_name', 'unsubscribe_link', 'meeting_link', 'email']);

export function valueOf(name: string, ctx: RenderCtx): string | undefined {
  const c = ctx.contact; const custom = c.custom ?? {};
  switch (name) {
    case 'first_name': return c.first?.trim() || undefined;
    case 'last_name': return c.last?.trim() || undefined;
    case 'email': return c.email || undefined;
    case 'company': return ctx.company?.name?.trim() || custom.Company || undefined;
    case 'title': return c.title?.trim() || undefined;
    case 'industry': return ctx.company?.industry || custom.Industry || undefined;
    case 'country': return ctx.company?.country || custom.Country || undefined;
    case 'sender_name': return ctx.sender ?? 'The Lumenstack team';
    case 'unsubscribe_link': return 'https://lumenstack.example/unsubscribe';
    case 'meeting_link': return 'https://lumenstack.example/book';
    default:
      if (name.startsWith('custom.')) { const k = name.slice(7); const hit = Object.keys(custom).find((x) => x.toLowerCase() === k.toLowerCase()); return hit ? custom[hit]?.trim() || undefined : undefined; }
      return undefined;
  }
}

function conditions(text: string, ctx: RenderCtx): string {
  // innermost first, so simple nesting works
  const re = /\{\{#if\s+([^}]+?)\}\}((?:(?!\{\{#if)[\s\S])*?)(?:\{\{else\}\}((?:(?!\{\{#if)[\s\S])*?))?\{\{\/if\}\}/;
  let out = text; let guard = 0;
  while (re.test(out) && guard++ < 50) {
    out = out.replace(re, (_m, cond: string, yes: string, no?: string) => {
      const m = cond.match(/^([\w.\s]+?)\s*(=|!=)\s*(.+)$/);
      let ok: boolean;
      if (m) { const v = (valueOf(m[1].trim(), ctx) ?? '').toLowerCase(); const want = m[3].trim().replace(/^["']|["']$/g, '').toLowerCase(); ok = m[2] === '=' ? v === want : v !== want; }
      else ok = !!valueOf(cond.trim(), ctx);
      return ok ? yes : no ?? '';
    });
  }
  return out;
}

function fill(text: string, ctx: RenderCtx, missing: Set<string>, unresolved: Set<string>) {
  return conditions(text, ctx).replace(VAR, (_m, name: string, fb?: string) => {
    const n = name.trim();
    if (!KNOWN.has(n) && !n.startsWith('custom.')) { unresolved.add(n); return `{{${n}}}`; }
    const v = valueOf(n, ctx);
    if (v) return v;
    if (fb !== undefined) return fb;
    missing.add(n); return '';
  });
}

export function render(v: Pick<TemplateVariant, 'subject' | 'preview' | 'body'>, ctx: RenderCtx): Rendered {
  const missing = new Set<string>(); const unresolved = new Set<string>();
  const subject = fill(v.subject, ctx, missing, unresolved).replace(/\s+/g, ' ').trim();
  const preview = fill(v.preview ?? '', ctx, missing, unresolved).trim();
  const body = fill(v.body, ctx, missing, unresolved).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // stray braces left after a typo, e.g. {first_name}
  for (const m of (subject + body).matchAll(/\{\{?[^{}\s]+\}?\}/g)) if (!m[0].startsWith('{{') || !m[0].endsWith('}}')) unresolved.add(m[0]);
  return { subject, preview, body, missing: [...missing], unresolved: [...unresolved] };
}

export interface LintIssue { key: string; severity: 'high' | 'medium' | 'low'; message: string; variant?: string; contact_id?: string }

const SPAMMY = ['guaranteed', '100% free', 'act now', 'risk-free', 'no obligation', 'click here', 'limited time', 'winner', 'urgent', 'buy now', '!!!', '$$$', 'once in a lifetime'];
const MISLEADING_SUBJECT = [/^\s*(re|fwd?)\s*:/i, /\binvoice\b/i, /\bpayment (due|overdue)\b/i, /\byour account\b/i, /\burgent\b/i, /\bfinal notice\b/i];

/** Words in a text that relate to a prospect's need. */
export function relevanceTo(text: string, needs: string[]): number {
  const t = text.toLowerCase();
  if (!needs.length) return 0;
  const hits = needs.filter((n) => NEEDS[n].words.some((w) => t.includes(w)));
  return hits.length / needs.length;
}

function wordsOf(s: string) { return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2); }

export function lintVariant(v: TemplateVariant, purpose: EmailTemplate['purpose']): LintIssue[] {
  const out: LintIssue[] = [];
  const all = `${v.subject}\n${v.body}`;
  const varsUsed = [...all.matchAll(VAR)].map((m) => m[1].trim());
  const unknown = varsUsed.filter((n) => !KNOWN.has(n) && !n.startsWith('custom.'));
  if (unknown.length) out.push({ key: 'unresolved_variable', severity: 'high', variant: v.key, message: `Unknown variable${unknown.length > 1 ? 's' : ''} ${unknown.map((u) => `{{${u}}}`).join(', ')} will appear as raw text. Check the spelling against the variable list.` });
  if (/\{[^{}]*\}/.test(all.replace(/\{\{[^{}]*\}\}/g, '')) || /\{\{[^}]*$/m.test(all)) out.push({ key: 'broken_variable', severity: 'high', variant: v.key, message: 'A variable has single braces or is not closed, so it will be sent as raw text. Use {{first_name}}.' });
  if (!varsUsed.some((n) => n !== 'unsubscribe_link' && n !== 'sender_name' && n !== 'meeting_link')) out.push({ key: 'no_personalisation', severity: 'medium', variant: v.key, message: 'Nothing in this email is specific to the reader. Use their name at least, and a detail that matters to their business (their industry, the problem they mentioned).' });
  if (varsUsed.filter((n) => n === 'first_name').length > 2) out.push({ key: 'over_personalisation', severity: 'low', variant: v.key, message: 'The first name is used more than twice. Repeating a name reads as automated, not personal.' });
  if (purpose !== 'reply' && !/\{\{\s*unsubscribe_link\s*\}\}/.test(v.body) && !/unsubscribe|opt out|opt-out/i.test(v.body)) out.push({ key: 'no_unsubscribe', severity: 'high', variant: v.key, message: 'Marketing and outreach emails must tell people how to opt out. Add {{unsubscribe_link}} or a clear opt-out line.' });
  const spam = SPAMMY.filter((w) => all.toLowerCase().includes(w));
  if (spam.length) out.push({ key: 'pushy_language', severity: 'medium', variant: v.key, message: `Pressure or hype phrases (${spam.join(', ')}) make an email less trustworthy and more likely to be reported.` });
  if (MISLEADING_SUBJECT.some((re) => re.test(v.subject))) out.push({ key: 'misleading_subject', severity: 'high', variant: v.key, message: 'The subject suggests an existing conversation, an invoice or an account problem. A first outreach email must describe what it really is.' });
  if (v.subject.length > 0 && v.subject === v.subject.toUpperCase() && /[A-Z]{4,}/.test(v.subject)) out.push({ key: 'shouting_subject', severity: 'medium', variant: v.key, message: 'An all-capitals subject reads as shouting.' });
  if (!v.subject.trim()) out.push({ key: 'no_subject', severity: 'high', variant: v.key, message: 'Add a subject line.' });
  const links = [...v.body.matchAll(/https?:\/\/[^\s)>"]+|\[link\]|<link>|www\.[^\s]+/gi)].map((m) => m[0]);
  const broken = links.filter((l) => /\[link\]|<link>/i.test(l) || (!/\.example(\/|$)/.test(l) && !l.includes('{{')) || /^http:\/\//.test(l));
  if (broken.length) out.push({ key: 'broken_link', severity: 'medium', variant: v.key, message: `Link${broken.length > 1 ? 's' : ''} ${broken.join(', ')} ${broken.length > 1 ? 'look' : 'looks'} broken or unsafe. Use a real https link (in the Lab: a .example address).` });
  const w = wordsOf(v.body);
  if (w.length > 220) out.push({ key: 'too_long', severity: 'low', variant: v.key, message: `${w.length} words is long for a first email. Busy people read 50 to 125 words.` });
  if (w.length && w.length < 25) out.push({ key: 'too_short', severity: 'low', variant: v.key, message: 'The email is very short; it may not explain why you are writing.' });
  const counts = new Map<string, number>(); for (const x of w) counts.set(x, (counts.get(x) ?? 0) + 1);
  const rep = [...counts.entries()].filter(([x, k]) => k >= 5 && !['the', 'and', 'you', 'your', 'for', 'with', 'our', 'that', 'this'].includes(x));
  if (rep.length) out.push({ key: 'repetitive', severity: 'low', variant: v.key, message: `Repetitive wording (${rep.map(([x, k]) => `"${x}" x${k}`).join(', ')}).` });
  if (!/\?|reply|book|call|chat|meeting|let me know|would you/i.test(v.body)) out.push({ key: 'no_call_to_action', severity: 'medium', variant: v.key, message: 'There is no clear next step. Ask one simple question or suggest a short call.' });
  if (relevanceTo(all, Object.keys(NEEDS)) === 0 && !/\{\{\s*custom\./.test(all) && !/\{\{#if/.test(all)) out.push({ key: 'generic_value', severity: 'medium', variant: v.key, message: `The email does not mention any business problem ${SELLER.product} solves (dispatch, tracking, reporting, stock, invoicing, delays). Relevance, not volume, gets replies.` });
  return out;
}

export function lintTemplate(t: EmailTemplate): LintIssue[] {
  const out = t.variants.flatMap((v) => lintVariant(v, t.purpose));
  for (let i = 0; i < t.variants.length; i++) for (let j = i + 1; j < t.variants.length; j++) {
    const a = t.variants[i]; const b = t.variants[j];
    if (a.subject.trim() === b.subject.trim() && a.body.trim() === b.body.trim()) out.push({ key: 'duplicate_variant', severity: 'medium', variant: b.key, message: `Variants ${a.key} and ${b.key} are identical, so the A/B test cannot teach you anything.` });
  }
  if (t.ab_split && t.variants.length < 2) out.push({ key: 'ab_without_variants', severity: 'low', message: 'A/B testing is on but there is only one variant.' });
  return out;
}

/** Checks of a template against the actual recipients: missing values, wrong company names, irrelevant targeting. */
export function lintForRecipients(t: EmailTemplate, recipients: { id: string; ctx: RenderCtx }[]): LintIssue[] {
  const out: LintIssue[] = [];
  const missingBy = new Map<string, number>();
  for (const r of recipients) for (const v of t.variants) {
    const x = render(v, r.ctx);
    for (const m of x.missing) missingBy.set(m, (missingBy.get(m) ?? 0) + 1);
    const co = r.ctx.company?.name;
    if (co && co !== co.trim()) out.push({ key: 'company_name_format', severity: 'low', contact_id: r.id, message: `Company "${co}" has extra spaces and will render oddly.` });
    if (/^[A-Z\s]{3,}$/.test(r.ctx.contact.first ?? '') || /^[a-z]/.test(r.ctx.contact.first ?? '')) out.push({ key: 'name_format', severity: 'medium', contact_id: r.id, message: `"${r.ctx.contact.first}" will appear exactly like that in the greeting. Fix the capitalisation in the CRM first.` });
  }
  for (const [name, k] of missingBy) out.push({ key: 'missing_value', severity: 'high', message: `${k} recipient${k > 1 ? 's have' : ' has'} no value for {{${name}}}, so the sentence will read wrongly. Add a fallback like {{${name}|there}} or fix the records.` });
  const dedup = new Map<string, LintIssue>(); for (const i of out) dedup.set(`${i.key}:${i.contact_id ?? ''}:${i.message}`, i);
  return [...dedup.values()];
}

export const SAMPLE_TEMPLATE: EmailTemplate = {
  name: 'First outreach', purpose: 'outreach', format: 'plain', ab_split: false,
  variants: [{ key: 'A', subject: '', preview: '', body: '' }],
};
