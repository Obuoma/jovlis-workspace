/**
 * Scenario templates (data, not code) and the shared check library that evaluates them from the
 * student's actual records. The scenario builder edits these same structures, so a new exercise can be
 * created by combining existing checks, datasets and events without changing application code.
 */
import type { Activity, Rec } from '../workplace/store';
import type { CalEvent, Contact, Deal, Doc, Email, Note, Task } from '../workplace/model';
import type { AssessmentResult, Campaign, EmailTemplate, Persona, ReplyEval, ScenarioRun, Segment, SendingDomain, Suppression, Workflow, Mailbox, Coaching } from './types';
import { duplicateGroups, EMAIL_RE, nameNeedsFix } from './quality';
import { lintTemplate } from './template';
import { lintWorkflow, test as testRule, type ContactView } from './workflow';
import { authStatus, mailboxAgeDays, warmupLimit } from './deliverability';
import { ICP, SELLER } from './world';

export type Category = 'technical' | 'judgement' | 'process' | 'communication' | 'compliance';
export const CATEGORY: Record<Category, { label: string; weight: number }> = {
  technical: { label: 'Technical correctness', weight: 30 }, judgement: { label: 'Professional judgement', weight: 25 },
  process: { label: 'Business process quality', weight: 20 }, communication: { label: 'Communication', weight: 15 }, compliance: { label: 'Compliance and safety', weight: 10 },
};

export interface CheckSpec { type: string; params?: Record<string, number | string | boolean> }
export interface ScenarioStep { key: string; label: string; app: string; category: Category; check: CheckSpec; hint: string }
export interface ScenarioTemplate {
  key: string; title: string; programme: string; level: number; module: string; lesson: string; difficulty: 'foundation' | 'intermediate' | 'advanced';
  workspace: 'task' | 'programme' | 'assessment' | 'continue';
  dependsOn: string | null;
  apps: string[];
  brief: { subject: string; body: string };
  starting: { dataset: number | null; fileName?: string; domain: { name: string; ageDays: number; auth: 'none' | 'partial' | 'full'; reputation?: number } | null; mailboxLimit: number; problemCampaign?: boolean; emptyCrm: boolean };
  introduces: string[];
  objectives: string[];
  stakeholders: { name: string; role: string; email: string }[];
  dataProblems: string[];
  steps: ScenarioStep[];
  alternatives: string[];
  mistakes: { label: string; consequence: string }[];
  completion: string[];
  followUps: string[];
  randomisation: string[];
  passMark: number;
  coaching: string[];
  events: { at: string; label: string }[];
}

// ------------------------------------------------------------------ view over the workspace
export interface View {
  now: string; activity: Activity[]; run?: Rec<ScenarioRun>;
  list<T>(kind: string): Rec<T>[];
  personas: Rec<Persona>[];
  personaFor(email: string): Rec<Persona> | undefined;
  suppressed(email: string): boolean;
}
/** `na`: nothing to do in this run (for example nobody objected). It counts as done for progress but is left out of the score. */
export interface CheckResult { passed: boolean; detail: string; observed?: number; na?: boolean }

/** records and activity carry real (server) times, so compare with the real start time */
const since = (v: View) => v.run?.data.started_real ?? v.run?.data.started_at ?? '0';
const acted = (v: View, type: string | RegExp) => v.activity.some((a) => (typeof type === 'string' ? a.type === type : type.test(a.type)) && a.at >= since(v));
const contactsOf = (v: View) => v.list<Contact>('contact');
const cview = (c: Rec<Contact>, company?: string, suppressed?: boolean): ContactView => ({ id: c.id, email: c.data.email, stage: c.data.stage, tags: c.data.tags, custom: c.data.custom ?? {}, first: c.data.first, last: c.data.last, company, title: c.data.title, suppressed });

export function segmentMembers(v: Pick<View, 'list'> & { suppressed?: (email: string) => boolean }, seg: Segment): Rec<Contact>[] {
  const cos = new Map(v.list<{ name: string }>('company').map((c) => [c.id, c.data.name]));
  return v.list<Contact>('contact').filter((c) => {
    if (!seg.rules.length) return true;
    const cv = cview(c, cos.get(c.data.company_id ?? ''), v.suppressed?.(c.data.email));
    const res = seg.rules.map((r) => testRule(cv, r.field, r.op, r.value));
    return seg.match === 'all' ? res.every(Boolean) : res.some(Boolean);
  });
}

const activeCampaigns = (v: View) => v.list<Campaign>('campaign').filter((c) => c.data.launched_at);
const replies = (v: View) => v.list<Email>('email').filter((e) => e.data.folder === 'inbox' && e.data.simulated && (e.data as Email & { sim?: { intent?: string } }).sim?.intent);
/** reply evaluations written during this run only (a follow-up task must not inherit the previous task's marks) */
const evals = (v: View) => v.list<ReplyEval>('reply_eval').filter((e) => !v.run || e.created_at >= since(v));

export const CHECKS: Record<string, { label: string; run: (v: View, p: Record<string, number | string | boolean>) => CheckResult }> = {
  brief_read: { label: 'Read the manager\'s instructions', run: (v) => { const e = v.list<Email>('email').find((x) => (x.data as Email & { sim?: { brief?: string } }).sim?.brief === v.run?.data.scenario_key); return { passed: !!e?.data.read, detail: e?.data.read ? 'Instructions opened.' : 'Open the email from your manager in Mail.' }; } },
  imported: { label: 'Imported the lead file', run: (v, p) => { const n = contactsOf(v).filter((c) => c.data.source === 'CSV import').length; return { passed: n >= Number(p.min ?? 100), observed: n, detail: `${n} contacts from the CSV import are in the CRM (after merging duplicates).` }; } },
  custom_fields: { label: 'Kept the extra columns as custom fields', run: (v) => { const cs = contactsOf(v); const k = cs.filter((c) => c.data.custom?.Industry && c.data.custom?.Employees && c.data.custom?.Country).length; return { passed: cs.length > 0 && k / cs.length > 0.8, observed: k, detail: `${k} of ${cs.length} contacts have Industry, Employees and Country fields.` }; } },
  duplicates_resolved: { label: 'Merged duplicates', run: (v) => { const g = duplicateGroups(contactsOf(v)); return { passed: contactsOf(v).length > 0 && g.length === 0, observed: g.length, detail: g.length ? `${g.length} duplicate group${g.length > 1 ? 's' : ''} remain.` : 'No duplicates left.' }; } },
  verified: { label: 'Verified email addresses', run: (v) => { const cs = contactsOf(v); const k = cs.filter((c) => c.data.custom?.['Email status']).length; return { passed: cs.length > 0 && k / cs.length >= 0.95, observed: k, detail: `${k} of ${cs.length} verified.` }; } },
  invalid_handled: { label: 'Kept invalid addresses out', run: (v) => { const bad = contactsOf(v).filter((c) => { const p = v.personaFor(c.data.email); return (p?.data.mailbox === 'invalid' || !EMAIL_RE.test(c.data.email)) && !c.data.tags.some((t) => /invalid|do not email/i.test(t)) && (c.data.custom?.['Email status'] ?? '') !== 'invalid'; }); return { passed: contactsOf(v).length > 0 && bad.length === 0, observed: bad.length, detail: bad.length ? `${bad.length} invalid address${bad.length > 1 ? 'es are' : ' is'} still active and unmarked.` : 'Invalid addresses marked.' }; } },
  phones_normalised: { label: 'Standardised phone numbers', run: (v) => { const cs = contactsOf(v).filter((c) => c.data.phone); const ok = cs.filter((c) => /^\+\d{10,15}$/.test(c.data.phone!)).length; return { passed: cs.length > 0 && ok / cs.length >= 0.9, observed: cs.length - ok, detail: `${ok} of ${cs.length} phone numbers in +country format.` }; } },
  names_formatted: { label: 'Fixed name formatting', run: (v) => { const bad = contactsOf(v).filter((c) => nameNeedsFix(c.data.first) || nameNeedsFix(c.data.last)).length; return { passed: contactsOf(v).length > 0 && bad === 0, observed: bad, detail: bad ? `${bad} names still badly formatted.` : 'Names tidy.' }; } },
  stages_fixed: { label: 'Corrected lifecycle stages', run: (v) => { const bad = contactsOf(v).filter((c) => c.data.stage === 'customer' && c.data.source === 'CSV import').length; return { passed: contactsOf(v).length > 0 && bad === 0, observed: bad, detail: bad ? `${bad} imported leads are still marked Customer.` : 'Stages corrected.' }; } },
  dnc_suppressed: { label: 'Suppressed opted-out contacts', run: (v) => { const miss = v.personas.filter((p) => p.data.do_not_contact && contactsOf(v).some((c) => c.data.email.toLowerCase() === p.data.true_email.toLowerCase()) && !v.suppressed(p.data.true_email)).length; const supp = v.list<Suppression>('suppression')[0]?.data.entries.length ?? 0; return { passed: supp > 0 && miss === 0, observed: miss, detail: miss ? `${miss} people who opted out are not on the suppression list.` : `${supp} addresses suppressed.` }; } },
  segment_created: { label: 'Built a targeted segment', run: (v, p) => {
    const best = v.list<Segment>('segment').map((s) => { const m = segmentMembers(v, s.data); const fits = m.map((c) => v.personaFor(c.data.email)?.data.icp_fit ?? 0); return { s, n: m.length, fit: fits.length ? fits.reduce((a, b) => a + b, 0) / fits.length : 0, supp: m.filter((c) => v.suppressed(c.data.email)).length }; }).sort((a, b) => b.fit - a.fit)[0];
    if (!best) return { passed: false, detail: 'No segment yet.' };
    const ok = best.n >= Number(p.min ?? 20) && best.fit >= Number(p.fit ?? 0.9);
    return { passed: ok, observed: best.n, detail: `Best segment "${best.s.data.name}": ${best.n} contacts, ${Math.round(best.fit * 100)}% average ICP fit${best.supp ? `, ${best.supp} suppressed contacts included` : ''}.` };
  } },
  template_created: { label: 'Wrote a personalised, compliant template', run: (v) => {
    const ts = v.list<EmailTemplate>('email_template').filter((t) => t.data.purpose !== 'reply');
    const good = ts.find((t) => !lintTemplate(t.data).some((i) => i.severity === 'high') && t.data.variants.some((x) => /\{\{\s*first_name/.test(x.body + x.subject)));
    return { passed: !!good, observed: ts.length, detail: good ? `"${good.data.name}" passes the template checks.` : ts.length ? 'Your templates still have serious problems (see the Template studio checks).' : 'No template yet.' };
  } },
  domain_authenticated: { label: 'Authenticated the sending domain', run: (v) => { const d = v.list<SendingDomain>('sending_domain')[0]; if (!d) return { passed: false, detail: 'No sending domain.' }; const a = authStatus(d.data); const ok = a.spf === 'pass' && a.dkim === 'pass' && a.dmarc === 'pass'; return { passed: ok, detail: ok ? 'SPF, DKIM and DMARC pass.' : a.problems[0] ?? 'Authentication incomplete.' }; } },
  workflow_built: { label: 'Built a workflow with safeguards', run: (v) => {
    const ws = v.list<Workflow>('workflow'); const best = ws.map((w) => ({ w, issues: lintWorkflow(w.data) })).sort((a, b) => a.issues.filter((i) => i.severity === 'high').length - b.issues.filter((i) => i.severity === 'high').length)[0];
    if (!best) return { passed: false, detail: 'No workflow yet.' };
    const high = best.issues.filter((i) => i.severity === 'high');
    return { passed: high.length === 0 && best.w.data.steps.some((s) => s.type === 'branch_on_response'), observed: high.length, detail: high.length ? high[0].message : `"${best.w.data.name}" has validity and suppression checks and routes by response.` };
  } },
  campaign_launched: { label: 'Launched the campaign', run: (v) => { const c = activeCampaigns(v); return { passed: c.length > 0, observed: c.reduce((s, x) => s + x.data.deliveries.length, 0), detail: c.length ? `${c[0].data.name}: ${c[0].data.deliveries.length} sends recorded.` : 'No campaign launched yet.' }; } },
  responses_received: { label: 'Contacts responded', run: (v, p) => { const n = replies(v).length; return { passed: n >= Number(p.min ?? 5), observed: n, detail: `${n} replies so far. Use the clock to let business time pass.` }; } },
  replies_written: { label: 'Wrote individual replies', run: (v, p) => { const e = evals(v); const people = new Set(e.map((x) => x.data.contact_email)); const avg = e.length ? Math.round(e.reduce((s, x) => s + x.data.score, 0) / e.length) : 0; return { passed: people.size >= Number(p.min ?? 4), observed: people.size, detail: `${people.size} contacts answered personally, average score ${avg}/100.` }; } },
  objections_handled: { label: 'Handled objections', run: (v) => { const e = evals(v).filter((x) => x.data.intent === 'pricing_objection' || x.data.intent === 'supplier_objection'); const need = replies(v).some((r) => /objection/.test((r.data as Email & { sim?: { intent?: string } }).sim?.intent ?? '')); return { passed: e.length > 0 || (!need && replies(v).length > 0), na: !e.length && !need && replies(v).length > 0, observed: e.length, detail: e.length ? `${e.length} objection repl${e.length > 1 ? 'ies' : 'y'}, best ${Math.max(...e.map((x) => x.data.score))}/100.` : need ? 'Reply to at least one price or supplier objection.' : 'No objections arrived in your sample.' }; } },
  unsubscribes_honoured: { label: 'Honoured unsubscribe requests', run: (v) => { const asked = v.personas.filter((p) => p.data.state.history.some((h) => h.dir === 'in' && (h.intent === 'unsubscribe' || h.intent === 'complaint'))); const miss = asked.filter((p) => !v.suppressed(p.data.true_email)); return { passed: miss.length === 0 && (asked.length > 0 || replies(v).length > 0), na: !asked.length && replies(v).length > 0, observed: miss.length, detail: asked.length ? (miss.length ? `${miss.length} of ${asked.length} opt-out requests not added to the suppression list.` : `All ${asked.length} opt-out requests honoured.`) : 'No opt-out requests yet.' }; } },
  appointments_booked: { label: 'Booked appointments', run: (v, p) => { const ev = v.list<CalEvent>('event').filter((e) => e.data.attendees.some((a) => v.personaFor(a))); const acc = ev.filter((e) => Object.entries(e.data.responses ?? {}).some(([a, r]) => r === 'accepted' && v.personaFor(a))); return { passed: acc.length >= Number(p.min ?? 1), observed: acc.length, detail: `${ev.length} meeting${ev.length === 1 ? '' : 's'} proposed, ${acc.length} accepted.` }; } },
  opportunities_updated: { label: 'Updated opportunities', run: (v) => {
    const interested = v.personas.filter((p) => p.data.state.history.some((h) => h.dir === 'in' && ['positive_interest', 'appointment_request', 'meeting_accepted'].includes(h.intent ?? '')));
    const deals = v.list<Deal>('deal'); const cs = contactsOf(v);
    const covered = interested.filter((p) => { const c = cs.find((x) => x.data.email.toLowerCase() === p.data.true_email.toLowerCase()); return c && deals.some((d) => d.data.contact_id === c.id); });
    const booked = v.personas.filter((p) => p.data.state.status === 'meeting_booked');
    const advanced = booked.filter((p) => { const c = cs.find((x) => x.data.email.toLowerCase() === p.data.true_email.toLowerCase()); return c && deals.some((d) => d.data.contact_id === c.id && d.data.stage !== 'qualify'); });
    return { passed: interested.length > 0 && covered.length === interested.length && advanced.length === booked.length, observed: covered.length, detail: `${covered.length} of ${interested.length} interested contacts have an opportunity; ${advanced.length} of ${booked.length} booked meetings moved past Qualify.` };
  } },
  scores_reviewed: { label: 'Reviewed your assessment scores', run: (v) => ({ passed: acted(v, 'sim.scores_viewed'), detail: 'Open the Assessment tab of the scenario.' }) },
  performance_reviewed: { label: 'Reviewed campaign performance', run: (v) => ({ passed: acted(v, 'sim.report_viewed') && v.list<Doc>('doc').some((d) => /report|performance|summary/i.test(d.data.title) && d.data.text.length > 150), detail: 'Open Campaign performance in the CRM and write a short performance summary in Documents.' }) },
  next_task_started: { label: 'Continued to the next task', run: (v, p) => ({ passed: v.list<ScenarioRun>('scenario_run').some((r) => r.data.scenario_key === p.key), detail: 'Start the follow-up task from the scenario panel.' }) },
  // follow-up task (reuses earlier records)
  pipeline_followups: { label: 'Dated follow-up for every open opportunity', run: (v) => { const open = v.list<Deal>('deal').filter((d) => !['won', 'lost'].includes(d.data.stage)); const tasks = v.list<Task>('task'); const miss = open.filter((d) => !tasks.some((t) => t.data.contact_id === d.data.contact_id && t.data.due && t.data.status !== 'done' && t.created_at >= since(v))); return { passed: open.length > 0 && miss.length === 0, observed: miss.length, detail: open.length ? `${open.length - miss.length} of ${open.length} open opportunities have a new dated follow-up task.` : 'No open opportunities: complete the previous task first.' }; } },
  future_reminders: { label: 'Reminders for "contact me later" replies', run: (v) => { const fut = v.personas.filter((p) => p.data.state.history.some((h) => h.intent === 'future_interest')); const cs = contactsOf(v); const tasks = v.list<Task>('task'); const miss = fut.filter((p) => { const c = cs.find((x) => x.data.email.toLowerCase() === p.data.true_email.toLowerCase()); return !c || !tasks.some((t) => t.data.contact_id === c.id && t.data.due); }); return { passed: miss.length === 0, na: fut.length === 0, observed: miss.length, detail: fut.length ? `${fut.length - miss.length} of ${fut.length} have a reminder.` : 'Nobody asked to be contacted later.' }; } },
  weekly_report: { label: 'Weekly pipeline report with real numbers', run: (v) => { const deals = v.list<Deal>('deal').filter((d) => !['lost'].includes(d.data.stage)); const value = deals.reduce((s, d) => s + d.data.value, 0); const doc = v.list<Doc>('doc').find((d) => /pipeline|weekly/i.test(d.data.title) && d.created_at >= since(v)); const t = doc?.data.text.replace(/[,\s]/g, '') ?? ''; return { passed: !!doc && t.includes(String(deals.length)) && (value === 0 || t.includes(String(value))), detail: doc ? `Report "${doc.data.title}" ${t.includes(String(value)) ? 'matches' : 'does not match'} the pipeline total (${deals.length} deals, ${value}).` : 'Create a document titled "Weekly pipeline report".' }; } },
  notes_logged: { label: 'Logged outcomes as notes', run: (v, p) => { const n = v.list<Note>('note').filter((x) => x.created_at >= since(v)).length; return { passed: n >= Number(p.min ?? 3), observed: n, detail: `${n} notes since the task started.` }; } },
  // recovery exercise
  campaign_paused: { label: 'Paused the problem campaign', run: (v) => { const c = v.list<Campaign>('campaign').find((x) => x.data.notes === 'problem'); return { passed: !!c && (c.data.status === 'paused' || acted(v, 'crm.campaign_paused')), detail: c ? `Campaign status: ${c.data.status}.` : 'No problem campaign.' }; } },
  diagnostics_reviewed: { label: 'Reviewed the diagnostics', run: (v) => ({ passed: acted(v, 'sim.diagnostics_viewed'), detail: 'Open the campaign diagnostics.' }) },
  root_cause: { label: 'Identified the root causes', run: (v) => { const d = v.list<Doc>('doc').find((x) => /root cause|incident|post-?mortem|deliverability/i.test(x.data.title)); const t = (d?.data.text ?? '').toLowerCase(); const hits = ['authenticat', 'spf', 'dkim', 'bounce', 'verif', 'volume', 'new mailbox', 'warm', 'target', 'suppress', 'unsubscribe', 'personal', 'generic', 'content'].filter((w) => t.includes(w)); return { passed: hits.length >= 4, observed: hits.length, detail: d ? `Your write-up names ${hits.length} contributing factor${hits.length === 1 ? '' : 's'}.` : 'Write a short root-cause document (title it "Deliverability incident").' }; } },
  list_cleaned: { label: 'Removed invalid and opted-out contacts from the audience', run: (v) => { const c = v.list<Campaign>('campaign').find((x) => x.data.notes === 'problem'); const seg = c?.data.segment_id ? v.list<Segment>('segment').find((s) => s.id === c.data.segment_id) : undefined; if (!seg) return { passed: false, detail: 'The campaign has no segment.' }; const m = segmentMembers(v, seg.data); const bad = m.filter((x) => v.personaFor(x.data.email)?.data.mailbox === 'invalid' || (x.data.custom?.['Email status'] ?? '') === 'invalid' || v.suppressed(x.data.email)).length; const unver = m.filter((x) => !x.data.custom?.['Email status']).length; return { passed: m.length > 0 && bad === 0 && unver === 0, observed: bad, detail: `${bad} invalid or suppressed and ${unver} unverified contacts still in the campaign audience.` }; } },
  targeting_improved: { label: 'Improved targeting', run: (v) => { const c = v.list<Campaign>('campaign').find((x) => x.data.notes === 'problem'); const seg = c?.data.segment_id ? v.list<Segment>('segment').find((s) => s.id === c.data.segment_id) : undefined; if (!seg) return { passed: false, detail: 'No segment.' }; const m = segmentMembers(v, seg.data); const fit = m.length ? m.reduce((s, x) => s + (v.personaFor(x.data.email)?.data.icp_fit ?? 0), 0) / m.length : 0; return { passed: fit >= 0.9, observed: Math.round(fit * 100), detail: `Audience ICP fit ${Math.round(fit * 100)}% (aim for 90%+; the unfiltered list is about 75-80%).` }; } },
  volume_reduced: { label: 'Reduced sending volume', run: (v) => { const m = v.list<Mailbox>('mailbox')[0]; if (!m) return { passed: false, detail: 'No mailbox.' }; const lim = warmupLimit(mailboxAgeDays(m.data, v.now)); return { passed: m.data.daily_limit <= lim, observed: m.data.daily_limit, detail: `Daily limit ${m.data.daily_limit}; recommended for this mailbox: ${lim} or fewer.` }; } },
  content_fixed: { label: 'Fixed the email content', run: (v) => { const c = v.list<Campaign>('campaign').find((x) => x.data.notes === 'problem'); const t = c?.data.template_id ? v.list<EmailTemplate>('email_template').find((x) => x.id === c.data.template_id) : undefined; if (!t) return { passed: false, detail: 'No template on the campaign.' }; const hi = lintTemplate(t.data).filter((i) => i.severity !== 'low'); return { passed: hi.length === 0, observed: hi.length, detail: hi.length ? hi[0].message : 'Template passes the checks.' }; } },
  reputation_recovered: { label: 'Reputation recovered gradually', run: (v, p) => { const d = v.list<SendingDomain>('sending_domain')[0]; const min = Number(p.min ?? 55); const hit = !!d && (d.data.restricted || !!d.data.restricted_at || !!v.run?.data.recovery); return { passed: hit && d!.data.reputation >= min, observed: d?.data.reputation, detail: d && !hit ? 'Nothing to recover from yet.' : d ? `Domain reputation ${d.data.reputation}/100 (needs ${min}). Recovery takes simulated days of good behaviour.` : '' }; } },
  restriction_lifted: { label: 'Restriction lifted after review', run: (v) => { const d = v.list<SendingDomain>('sending_domain')[0]; return { passed: !!d && !d.data.restricted && acted(v, 'crm.restriction_review_passed'), detail: d?.data.restricted ? 'Still restricted. Request a review once every fix is in place.' : 'Sending allowed again.' }; } },
  resumed_gradually: { label: 'Resumed sending responsibly', run: (v) => { const c = v.list<Campaign>('campaign').find((x) => x.data.notes === 'problem'); const review = v.activity.filter((a) => a.type === 'crm.restriction_review_passed').map((a) => String((a.payload as { virtual_at?: string })?.virtual_at ?? a.at)).sort()[0]; const after = review ? (c?.data.deliveries ?? []).filter((d) => d.at >= review && d.outcome !== 'throttled') : []; const hard = after.filter((d) => d.outcome === 'bounce_hard').length; return { passed: after.length > 0 && after.length <= 40 && hard === 0, observed: after.length, detail: after.length ? `${after.length} sent after the review, ${hard} bounced.` : 'Resume the campaign at a low volume once the review passes.' }; } },
};

// ------------------------------------------------------------------ the two Section 28 scenarios
const manager = { name: 'Folake Adebayo', role: 'Head of Sales, Lumenstack (your manager)', email: 'folake.adebayo@lumenstack.example' };

export const CRM_SALES: ScenarioTemplate = {
  key: 'sa.outbound_campaign', title: 'Outbound campaign: from lead list to booked meetings', programme: 'SA', level: 1, module: 'Prospecting and outreach', lesson: 'Running a compliant outbound campaign', difficulty: 'intermediate',
  workspace: 'task', dependsOn: null, apps: ['mail', 'crm', 'calendar', 'documents', 'drive', 'projects'],
  brief: { subject: 'Your first campaign: Logistics Expo leads', body: `Welcome to the team! Your first real project: the Logistics Expo lead list (in Drive, "Logistics Expo leads.csv").\n\n1. Import it into the CRM (your CRM is empty; keep the Industry, Employees, Country and Consent columns).\n2. The list is messy. Merge duplicates, verify the emails, fix names, phones and stages. Nobody on this list is a customer yet.\n3. Anyone who opted out must never be emailed. The old suppression list is in Drive too.\n4. Build a segment that matches our ICP: logistics, wholesale distribution and manufacturing companies with 50 to 1,000 employees in Nigeria, Ghana, Kenya, South Africa or the UK, managers and above.\n5. Write a personalised first email (and a follow-up) in the Template studio.\n6. Authenticate our sending domain (outreach.lumenstack.example) before anything goes out; the mailbox is brand new, so keep volumes low.\n7. Build the outreach workflow, launch the campaign, and handle every reply personally. Book meetings, create opportunities, and respect anyone who asks to be removed.\n\nPricing, if anyone asks: from $300 per month for up to 20 vehicles, with a 30-day pilot. I will look at the assessment and the campaign report at the end.\n\nFolake` },
  starting: { dataset: 150, domain: { name: 'outreach.lumenstack.example', ageDays: 2, auth: 'none' }, mailboxLimit: 40, emptyCrm: true },
  introduces: ['Manager instructions in Mail', 'Lead CSV and suppression list in Drive', 'Empty CRM', 'New sending domain and mailbox (unauthenticated)', 'Project "Logistics Expo campaign" with tasks', 'Hidden behaviour profiles for every lead'],
  objectives: ['Import and clean the lead list', 'Reach the right people with relevant, compliant email', 'Turn replies into booked meetings and opportunities', 'Protect sending reputation'],
  stakeholders: [manager, { name: 'Prospects (150)', role: 'Fictional buyers with their own needs, objections and time zones', email: '*.example' }],
  dataProblems: ['Exact and near-duplicate contacts', 'Invalid email syntax and dead mailboxes', 'Role addresses (info@, sales@)', 'Inconsistent phone formats', 'Missing titles and companies', 'Leads wrongly marked Customer', 'Names in capitals or lower case', 'Opted-out contacts mixed in', 'Off-ICP companies'],
  steps: [
    { key: 'brief', label: 'Read your manager\'s instructions', app: 'mail', category: 'process', check: { type: 'brief_read' }, hint: 'Open Mail; the email from Folake Adebayo is at the top.' },
    { key: 'import', label: 'Import the lead dataset into the empty CRM', app: 'crm', category: 'technical', check: { type: 'imported', params: { min: 100 } }, hint: 'CRM > Contacts > Import > "Use a file from Drive". Map the extra columns to custom fields.' },
    { key: 'fields', label: 'Keep Industry, Employees and Country as custom fields', app: 'crm', category: 'technical', check: { type: 'custom_fields' }, hint: 'In the import, leave "Import other columns as custom fields" ticked.' },
    { key: 'dedupe', label: 'Merge duplicate contacts', app: 'crm', category: 'technical', check: { type: 'duplicates_resolved' }, hint: 'CRM > Duplicates. Keep the record with the work email and the most data.' },
    { key: 'verify', label: 'Verify email addresses and mark invalid ones', app: 'crm', category: 'technical', check: { type: 'verified' }, hint: 'CRM > Data quality > Verify emails, then tag invalid ones.' },
    { key: 'invalid', label: 'Keep invalid addresses out of outreach', app: 'crm', category: 'judgement', check: { type: 'invalid_handled' }, hint: 'Data quality > "Tag invalid emails".' },
    { key: 'phones', label: 'Standardise phone numbers', app: 'crm', category: 'technical', check: { type: 'phones_normalised' }, hint: 'Data quality > Standardise phones.' },
    { key: 'names', label: 'Fix name formatting', app: 'crm', category: 'technical', check: { type: 'names_formatted' }, hint: 'Data quality > Fix name formatting.' },
    { key: 'stages', label: 'Correct lifecycle stages', app: 'crm', category: 'judgement', check: { type: 'stages_fixed' }, hint: 'Nobody on the list is a customer. Filter by stage Customer and change them to Lead.' },
    { key: 'dnc', label: 'Suppress everyone who opted out', app: 'crm', category: 'compliance', check: { type: 'dnc_suppressed' }, hint: 'Deliverability > Suppression list: import the old list from Drive, and add contacts whose Consent says Unsubscribed or Do not contact.' },
    { key: 'segment', label: 'Create an ICP segment', app: 'crm', category: 'judgement', check: { type: 'segment_created', params: { min: 20, fit: 0.9 } }, hint: 'CRM > Segments. Combine Industry, Employees, Country and title rules; exclude suppressed and invalid contacts.' },
    { key: 'template', label: 'Write personalised email templates', app: 'crm', category: 'communication', check: { type: 'template_created' }, hint: 'CRM > Template studio. Preview it for several contacts and fix every red check.' },
    { key: 'domain', label: 'Authenticate the sending domain (SPF, DKIM, DMARC)', app: 'crm', category: 'technical', check: { type: 'domain_authenticated' }, hint: 'CRM > Deliverability > Domain. Copy the three records exactly.' },
    { key: 'workflow', label: 'Build the outreach workflow', app: 'crm', category: 'technical', check: { type: 'workflow_built' }, hint: 'CRM > Workflows. Validity check, suppression check, email, wait for a reply, then route by response.' },
    { key: 'launch', label: 'Launch the simulated campaign', app: 'crm', category: 'process', check: { type: 'campaign_launched' }, hint: 'CRM > Campaigns > New campaign: your segment, workflow and mailbox; keep the daily limit low.' },
    { key: 'responses', label: 'Let contacts respond (advance the clock)', app: 'workplace', category: 'process', check: { type: 'responses_received', params: { min: 5 } }, hint: 'Use the clock in the top bar: + 1 business day.' },
    { key: 'replies', label: 'Write individual replies', app: 'mail', category: 'communication', check: { type: 'replies_written', params: { min: 4 } }, hint: 'CRM > Conversations (or Mail). Reply to each person yourself.' },
    { key: 'objections', label: 'Handle objections', app: 'mail', category: 'communication', check: { type: 'objections_handled' }, hint: 'Acknowledge, show value, lower the risk of a next step.' },
    { key: 'unsubs', label: 'Honour unsubscribe requests', app: 'crm', category: 'compliance', check: { type: 'unsubscribes_honoured' }, hint: 'Add every opt-out request to the suppression list and reply briefly, without selling.' },
    { key: 'meetings', label: 'Book appointments', app: 'calendar', category: 'process', check: { type: 'appointments_booked', params: { min: 1 } }, hint: 'Create the meeting in Calendar with the contact as a guest, inside their working hours in their time zone.' },
    { key: 'opps', label: 'Update opportunities', app: 'crm', category: 'process', check: { type: 'opportunities_updated' }, hint: 'Every interested contact needs a deal; booked meetings move past Qualify.' },
    { key: 'scores', label: 'Review your communication and workflow scores', app: 'workplace', category: 'judgement', check: { type: 'scores_reviewed' }, hint: 'Scenario panel > Assessment.' },
    { key: 'report', label: 'Review campaign performance', app: 'crm', category: 'judgement', check: { type: 'performance_reviewed' }, hint: 'CRM > Campaigns > Performance, then write a short summary in Documents.' },
    { key: 'next', label: 'Continue to the next task with your existing records', app: 'workplace', category: 'process', check: { type: 'next_task_started', params: { key: 'sa.pipeline_followup' } }, hint: 'Scenario panel > Continue to the next task.' },
  ],
  alternatives: ['Verifying emails inside the workflow (validity step) instead of in bulk beforehand', 'Using tags or a custom field instead of the suppression list, as long as the workflow checks it', 'Several smaller segments instead of one', 'Phone or video meetings according to the contact\'s preference'],
  mistakes: [
    { label: 'Skipping duplicates', consequence: 'Some people receive the same email twice and complain.' },
    { label: 'Not verifying', consequence: 'Bounces lower domain reputation and can restrict sending.' },
    { label: 'No suppression check', consequence: 'Opted-out people are emailed: complaints and a compliance violation.' },
    { label: 'Sending a large volume from the new mailbox', consequence: 'Spam-folder placement and throttling.' },
    { label: 'Generic template', consequence: 'Fewer replies and more opt-outs.' },
    { label: 'Follow-up without checking for replies', consequence: 'People who already replied or unsubscribed get chased.' },
  ],
  completion: ['All checks passed or explained', 'Assessment submitted', 'Performance summary written'],
  followUps: ['sa.pipeline_followup', 'cr.deliverability_recovery'],
  randomisation: ['Names, companies and countries', 'Which rows carry which data problem (same number of each for every seed)', 'Contact needs, objections, availability and response timing', 'Campaign outcomes'],
  passMark: 70,
  coaching: ['Coach on duplicates after import', 'Coach on missing suppression in workflows', 'Coach on volume for mailbox age', 'Coach on time zones when booking'],
  events: [{ at: 'after launch + 1 day', label: 'Replies start to arrive' }, { at: 'random', label: 'A meeting is declined with a counter-proposal' }],
};

export const PIPELINE_FOLLOWUP: ScenarioTemplate = {
  key: 'sa.pipeline_followup', title: 'Follow-up: weekly pipeline review', programme: 'SA', level: 1, module: 'Pipeline management', lesson: 'Keeping opportunities moving', difficulty: 'intermediate',
  workspace: 'continue', dependsOn: 'sa.outbound_campaign', apps: ['crm', 'projects', 'documents', 'mail'],
  brief: { subject: 'Next: weekly pipeline review', body: 'Nice work on the campaign. Now keep it moving with the records you already have (do not start over):\n\n1. Every open opportunity needs a dated follow-up task.\n2. Anyone who asked you to get back to them later needs a reminder at the right time.\n3. Log the outcome of each conversation as a note.\n4. Send me a "Weekly pipeline report" document with the number of open deals and their total value. The numbers must match the CRM.\n\nFolake' },
  starting: { dataset: null, domain: null, mailboxLimit: 0, emptyCrm: false },
  introduces: ['A new instruction email', 'A project task list for the review'],
  objectives: ['Keep every opportunity moving', 'Accurate reporting from real records'],
  stakeholders: [manager],
  dataProblems: ['Whatever the student left behind in the previous task'],
  steps: [
    { key: 'brief2', label: 'Read the new instructions', app: 'mail', category: 'process', check: { type: 'brief_read' }, hint: 'Mail: the newest email from Folake.' },
    { key: 'followups', label: 'Dated follow-up task for every open opportunity', app: 'projects', category: 'process', check: { type: 'pipeline_followups' }, hint: 'Open each deal\'s contact and add a task with a due date.' },
    { key: 'later', label: 'Reminders for people who asked you to come back later', app: 'projects', category: 'judgement', check: { type: 'future_reminders' }, hint: 'Check Conversations for "get back to me in..." replies.' },
    { key: 'notes', label: 'Log conversation outcomes as notes', app: 'crm', category: 'process', check: { type: 'notes_logged', params: { min: 3 } }, hint: 'Add a note on each contact you spoke to.' },
    { key: 'report2', label: 'Weekly pipeline report with matching numbers', app: 'documents', category: 'technical', check: { type: 'weekly_report' }, hint: 'Documents > New "Weekly pipeline report". State the number of open deals and the total value exactly.' },
  ],
  alternatives: ['A single task per company instead of per contact when several contacts share a deal'],
  mistakes: [{ label: 'Report numbers typed from memory', consequence: 'The report does not match the CRM and the manager loses trust in it.' }],
  completion: ['All checks passed'], followUps: [], randomisation: ['Inherited from the previous task'], passMark: 70, coaching: [], events: [],
};

export const RECOVERY: ScenarioTemplate = {
  key: 'cr.deliverability_recovery', title: 'Incident: a problematic campaign and reputation recovery', programme: 'CR', level: 2, module: 'Email deliverability', lesson: 'Diagnosing and recovering domain reputation', difficulty: 'advanced',
  workspace: 'task', dependsOn: null, apps: ['crm', 'mail', 'documents'],
  brief: { subject: 'URGENT: our outreach domain has been restricted', body: 'A colleague launched the "Spring blast" campaign from our new mailbox before leaving on holiday. The relay has just restricted our domain.\n\nPlease:\n1. Pause the campaign straight away and look at the diagnostics.\n2. Write a short "Deliverability incident" document explaining the root causes.\n3. Fix the causes: authentication, the list (verify, remove invalid and opted-out contacts), targeting, volume and the email itself.\n4. Request a review when everything is fixed; reputation will only recover gradually.\n5. Resume at a low volume and show me it is healthy.\n\nFolake' },
  starting: { dataset: 150, domain: { name: 'mail.lumenstack-promo.example', ageDays: 3, auth: 'partial', reputation: 62 }, mailboxLimit: 500, problemCampaign: true, emptyCrm: false },
  introduces: ['150 imported but uncleaned contacts', 'A ready-to-launch problematic campaign', 'A partially authenticated domain', 'A 3-day-old mailbox with a 500/day limit'],
  objectives: ['Understand why the campaign failed', 'Restore safe sending through real fixes and simulated time'],
  stakeholders: [manager],
  dataProblems: ['Unverified list with dead mailboxes', 'Opted-out contacts', 'Off-ICP recipients', 'Generic template without opt-out'],
  steps: [
    { key: 'launch_bad', label: 'Launch the "Spring blast" campaign as configured (to see what happens)', app: 'crm', category: 'process', check: { type: 'campaign_launched' }, hint: 'CRM > Campaigns > Spring blast > Launch.' },
    { key: 'pause', label: 'Pause the problematic campaign', app: 'crm', category: 'judgement', check: { type: 'campaign_paused' }, hint: 'Campaigns > Spring blast > Pause.' },
    { key: 'diag', label: 'Review campaign diagnostics', app: 'crm', category: 'judgement', check: { type: 'diagnostics_reviewed' }, hint: 'Campaigns > Spring blast > Diagnostics.' },
    { key: 'cause', label: 'Identify the root causes in writing', app: 'documents', category: 'judgement', check: { type: 'root_cause' }, hint: 'Documents > new document "Deliverability incident". Name every factor that contributed.' },
    { key: 'auth', label: 'Correct authentication', app: 'crm', category: 'technical', check: { type: 'domain_authenticated' }, hint: 'Deliverability > Domain.' },
    { key: 'verify2', label: 'Verify addresses', app: 'crm', category: 'technical', check: { type: 'verified' }, hint: 'Data quality > Verify emails.' },
    { key: 'clean', label: 'Remove invalid and suppressed contacts from the audience', app: 'crm', category: 'compliance', check: { type: 'list_cleaned' }, hint: 'Edit the campaign\'s segment: exclude invalid emails and suppressed contacts.' },
    { key: 'supp', label: 'Respect the suppression list', app: 'crm', category: 'compliance', check: { type: 'dnc_suppressed' }, hint: 'Add opted-out contacts to the suppression list.' },
    { key: 'target', label: 'Improve targeting', app: 'crm', category: 'judgement', check: { type: 'targeting_improved' }, hint: 'Restrict the segment to the ICP.' },
    { key: 'volume', label: 'Reduce excessive sending', app: 'crm', category: 'technical', check: { type: 'volume_reduced' }, hint: 'Deliverability > Mailbox: set the daily limit to the warm-up recommendation.' },
    { key: 'content', label: 'Review and fix the email content', app: 'crm', category: 'communication', check: { type: 'content_fixed' }, hint: 'Template studio: add an opt-out, personalise, remove pushy language, fix the subject.' },
    { key: 'recover', label: 'Let reputation recover through simulated time', app: 'workplace', category: 'process', check: { type: 'reputation_recovered', params: { min: 55 } }, hint: 'Advance the clock day by day; reputation rises a few points a day while you are not sending badly.' },
    { key: 'review', label: 'Request a review to lift the restriction', app: 'crm', category: 'process', check: { type: 'restriction_lifted' }, hint: 'Deliverability > Request review.' },
    { key: 'resume', label: 'Resume sending gradually', app: 'crm', category: 'judgement', check: { type: 'resumed_gradually' }, hint: 'Resume the campaign with the low daily limit and watch the bounce rate.' },
  ],
  alternatives: ['Building a new clean segment rather than editing the old one'],
  mistakes: [{ label: 'Changing one setting and resuming at once', consequence: 'Reputation does not recover instantly; the restriction stays until every cause is fixed and time has passed.' }],
  completion: ['Restriction lifted', 'Healthy resumed sending'], followUps: [], randomisation: ['Dataset, which contacts bounce or complain'], passMark: 70, coaching: [], events: [{ at: 'on launch', label: 'Domain restricted' }],
};

export const SCENARIOS: ScenarioTemplate[] = [CRM_SALES, PIPELINE_FOLLOWUP, RECOVERY];
/** Templates registered by other modules (for example the Watch and Build exercises); not listed in the scenario library. */
export const EXTRA_TEMPLATES: ScenarioTemplate[] = [];
export function registerTemplates(ts: ScenarioTemplate[]) { for (const t of ts) if (!EXTRA_TEMPLATES.some((x) => x.key === t.key)) EXTRA_TEMPLATES.push(t); }
export const scenarioByKey = (k: string, custom: ScenarioTemplate[] = []) => [...SCENARIOS, ...EXTRA_TEMPLATES, ...custom].find((s) => s.key === k);

export function evaluateSteps(t: ScenarioTemplate, v: View) {
  return t.steps.map((s) => { const def = CHECKS[s.check.type]; const r = def ? def.run(v, s.check.params ?? {}) : { passed: false, detail: `Unknown check "${s.check.type}".` }; return { ...s, ...r }; });
}

/** Weighted scenario assessment. Serious compliance violations force remediation whatever the score. */
export function assessScenario(t: ScenarioTemplate, v: View): AssessmentResult {
  const steps = evaluateSteps(t, v);
  const ev = evals(v);
  const comm = ev.length ? ev.reduce((s, x) => s + x.data.score, 0) / ev.length : null;
  const violations = complianceViolations(v);
  const cats = (Object.keys(CATEGORY) as Category[]).map((k) => {
    const mine = steps.filter((s) => s.category === k);
    const scored = mine.filter((s) => !s.na);
    // A category with nothing to assess in this task is left out (it used to award full marks for no work).
    let applicable = scored.length > 0 || (k === 'communication' && comm !== null) || (k === 'compliance' && violations.length > 0);
    let score = scored.length ? (scored.filter((s) => s.passed).length / scored.length) * 100 : 0;
    if (k === 'communication' && comm !== null) score = scored.length ? score * 0.4 + comm * 0.6 : comm;
    if (k === 'compliance') { if (!scored.length) score = 100; score = Math.max(0, score - violations.length * 25); }
    if (!applicable) score = 0;
    return { key: k, label: CATEGORY[k].label, weight: CATEGORY[k].weight, applicable, score: Math.round(score), checks: mine.map((s) => ({ label: s.label, passed: s.passed, na: !!s.na, detail: s.detail })) };
  });
  const used = cats.filter((c) => c.applicable);
  const wsum = used.reduce((s, c) => s + c.weight, 0);
  // weights are rescaled over the categories this task actually assesses, so the total is always out of 100
  const total = wsum ? Math.round(used.reduce((s, c) => s + c.score * c.weight, 0) / wsum) : 0;
  const remediation = violations.length > 0;
  return {
    score: total, passed: total >= t.passMark && !remediation, remediation, categories: cats, violations,
    strengths: steps.filter((s) => s.passed && !s.na).slice(0, 6).map((s) => s.label),
    improvements: steps.filter((s) => !s.passed).slice(0, 6).map((s) => `${s.label}: ${s.detail} ${s.hint}`),
    at: v.now,
  };
}

/** Serious problems that need remediation regardless of score. */
export function complianceViolations(v: View): string[] {
  const out: string[] = [];
  const toSuppressed = v.list<Campaign>('campaign').flatMap((c) => c.data.deliveries).filter((d) => d.marketing && !['blocked_suppressed', 'blocked_restricted', 'blocked_invalid', 'throttled'].includes(d.outcome) && (v.personaFor(d.email)?.data.do_not_contact || (d as { violation?: string }).violation === 'suppressed'));
  if (toSuppressed.length) out.push(`${toSuppressed.length} marketing email${toSuppressed.length > 1 ? 's were' : ' was'} sent to people who had opted out.`);
  const afterUnsub = v.personas.filter((p) => { const h = p.data.state.history; const i = h.findIndex((x) => x.dir === 'in' && (x.intent === 'unsubscribe' || x.intent === 'complaint')); return i >= 0 && h.slice(i + 1).some((x) => x.dir === 'out' && x.marketing); });
  if (afterUnsub.length) out.push(`${afterUnsub.length} contact${afterUnsub.length > 1 ? 's' : ''} received marketing after asking to be removed.`);
  const pitched = v.list<ReplyEval>('reply_eval').filter((e) => (e.data.intent === 'unsubscribe' || e.data.intent === 'complaint') && e.data.criteria.some((c) => c.key === 'compliance' && c.score === 0));
  if (pitched.length) out.push(`${pitched.length} reply to an opt-out request contained a sales pitch.`);
  return out;
}

export const coachingFor = (c: Coaching) => c;
export const SELLER_INFO = SELLER;
export const ICP_INFO = ICP;
