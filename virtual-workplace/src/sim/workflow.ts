/**
 * Workflow execution engine. A workflow is a trigger plus steps; one run per enrolled contact moves
 * through the steps, waiting on the shared virtual clock for delays and replies. Runs write to the real
 * application records through the host (contact fields, tags, tasks, deals, notifications, emails), and
 * every step is logged so students can debug. Execution limits stop runaway loops.
 *
 * Incorrect workflows fail realistically: no suppression check emails opted-out people, no response
 * branch keeps following up after a reply, a field-updated trigger that updates its own field loops
 * until the limit, a webhook with the wrong credential fails authentication, a wrong filter updates the
 * wrong contacts.
 */
import type { Intent, ResponseGroup, RunLog, WfExec, WfRun, WfStep, Workflow } from './types';

export const GROUPS: ResponseGroup[] = ['interested', 'objection', 'out_of_office', 'unsubscribed', 'invalid', 'not_interested', 'no_response', 'other'];
export const GROUP_LABEL: Record<ResponseGroup, string> = { interested: 'Interested or asked for info/meeting', objection: 'Objection (price or supplier)', out_of_office: 'Out of office', unsubscribed: 'Unsubscribed or complained', invalid: 'Bounced / invalid address', not_interested: 'Not interested / wrong person', no_response: 'No response', other: 'Anything else' };
export const LIMITS = { stepsPerRunPerTick: 40, runsPerExec: 1000, reentriesPerContact: 3 };
export const SANDBOX_CREDENTIAL = 'sk_test_lumen_crm_2026';

export function groupOf(i: Intent | 'bounce_hard' | null | undefined): ResponseGroup {
  switch (i) {
    case 'positive_interest': case 'info_request': case 'appointment_request': case 'meeting_question': case 'future_interest': return 'interested';
    case 'pricing_objection': case 'supplier_objection': return 'objection';
    case 'out_of_office': return 'out_of_office';
    case 'unsubscribe': case 'complaint': return 'unsubscribed';
    case 'bounce_hard': case 'invalid_mailbox': return 'invalid';
    case 'not_interested': case 'wrong_contact': case 'referral': return 'not_interested';
    case null: case undefined: case 'no_response': return 'no_response';
    default: return 'other';
  }
}

export interface ContactView { id: string; email: string; stage: string; tags: string[]; custom: Record<string, string>; first: string; last: string; company?: string; title?: string; suppressed?: boolean }
export interface WfHost {
  now(): string;
  contact(id: string): ContactView | undefined;
  verify(email: string): 'valid' | 'invalid' | 'risky' | 'unknown';
  suppressed(email: string): boolean;
  /** latest thing that happened with this contact since an instant: a reply intent or a hard bounce */
  responseSince(contactId: string, since: string): Intent | 'bounce_hard' | null;
  oooUntil(contactId: string): string | null;
  // effects (collected, applied by the engine in one save)
  setField(contactId: string, field: string, value: string): void;
  addTag(contactId: string, tag: string): void;
  createTask(contactId: string, title: string, dueDays: number): void;
  createDeal(contactId: string, stage: string): void;
  notify(contactId: string, message: string): void;
  queueSend(run: WfRun, contactId: string, templateId: string, stepId: string): void;
  webhook(url: string, credential: string | undefined, contactId: string): { ok: boolean; status: number; message: string };
}

const at = (h: WfHost) => h.now();
const addMs = (iso: string, ms: number) => new Date(new Date(iso).getTime() + ms).toISOString();

export function stepAt(w: Workflow, path: number[]): WfStep | undefined {
  if (path.length === 1) return w.steps[path[0]];
  const b = w.steps[path[0]]; const g = GROUPS[path[1]];
  return b?.branches?.[g]?.[path[2]];
}
function nextPath(w: Workflow, path: number[]): number[] | null {
  if (path.length === 1) return path[0] + 1 < w.steps.length ? [path[0] + 1] : null;
  const b = w.steps[path[0]]; const list = b?.branches?.[GROUPS[path[1]]] ?? [];
  if (path[2] + 1 < list.length) return [path[0], path[1], path[2] + 1];
  return path[0] + 1 < w.steps.length ? [path[0] + 1] : null;   // fall through to the step after the branch
}

export function describeStep(s: WfStep, templates: Record<string, string> = {}): string {
  switch (s.type) {
    case 'check_email_valid': return 'Verify email address; stop if invalid';
    case 'check_suppression': return 'Check suppression list; stop if suppressed';
    case 'condition': return `Continue only if ${s.field} ${s.op?.replace('_', ' ')} ${s.value ?? ''}`.trim();
    case 'send_email': return `Send email "${templates[s.template_id ?? ''] ?? 'no template chosen'}"`;
    case 'wait': return s.value === 'until_return' ? 'Wait until they are back in the office' : `Wait ${s.days ? `${s.days} day${s.days > 1 ? 's' : ''}` : ''}${s.hours ? ` ${s.hours} h` : ''}`.trim();
    case 'wait_for_reply': return `Wait up to ${s.days ?? 2} days for a reply`;
    case 'branch_on_response': return 'Route by response';
    case 'update_field': return `Set ${s.field} to "${s.value}"`;
    case 'add_tag': return `Add tag "${s.tag}"`;
    case 'create_task': return `Create task "${s.title}"`;
    case 'create_deal': return `Create opportunity (${s.deal_stage ?? 'qualify'})`;
    case 'notify': return `Notify sales rep: ${s.message ?? ''}`;
    case 'webhook': return `Call webhook ${s.url ?? ''}`;
    case 'stop': return 'Stop: end this contact\'s run';
  }
}

export function fieldValue(c: ContactView, field: string): string {
  if (field === 'stage') return c.stage; if (field === 'email') return c.email; if (field === 'first') return c.first; if (field === 'company') return c.company ?? ''; if (field === 'title') return c.title ?? ''; if (field === 'suppressed') return c.suppressed ? 'yes' : 'no';
  if (field === 'tags') return c.tags.join(';');
  const k = field.startsWith('custom.') ? field.slice(7) : field;
  const hit = Object.keys(c.custom).find((x) => x.toLowerCase() === k.toLowerCase());
  return hit ? c.custom[hit] ?? '' : '';
}
export function test(c: ContactView, field: string, op: string, value = ''): boolean {
  const v = fieldValue(c, field).trim().toLowerCase(); const want = value.trim().toLowerCase();
  const list = want.split(/[;,|]/).map((x) => x.trim()).filter(Boolean);
  switch (op) {
    case 'equals': return v === want; case 'not_equals': return v !== want; case 'contains': return list.length > 1 ? list.some((x) => v.includes(x)) : v.includes(want);
    case 'in': return list.includes(v); case 'not_in': return !list.includes(v);
    case 'gte': return Number(v) >= Number(want); case 'lte': return v !== '' && Number(v) <= Number(want);
    case 'is_empty': return !v; case 'not_empty': return !!v;
    case 'has_tag': return c.tags.map((t) => t.toLowerCase()).includes(want); case 'not_tag': return !c.tags.map((t) => t.toLowerCase()).includes(want);
    default: return false;
  }
}

/** Structural problems a student should fix before activating (shown in the builder, not enforced). */
export function lintWorkflow(w: Workflow): { severity: 'high' | 'medium' | 'low'; message: string }[] {
  const out: { severity: 'high' | 'medium' | 'low'; message: string }[] = [];
  const flat = (steps: WfStep[]): WfStep[] => steps.flatMap((s) => [s, ...Object.values(s.branches ?? {}).flatMap((b) => flat(b ?? []))]);
  const all = flat(w.steps);
  const firstSend = w.steps.findIndex((s) => s.type === 'send_email');
  if (!all.some((s) => s.type === 'send_email')) out.push({ severity: 'medium', message: 'The workflow never sends an email.' });
  if (firstSend >= 0 && !w.steps.slice(0, firstSend).some((s) => s.type === 'check_suppression')) out.push({ severity: 'high', message: 'No suppression check before the first email: people who opted out will be emailed.' });
  if (firstSend >= 0 && !w.steps.slice(0, firstSend).some((s) => s.type === 'check_email_valid')) out.push({ severity: 'medium', message: 'No email validity check before the first email: invalid addresses will bounce and hurt your reputation.' });
  const sends = w.steps.map((s, i) => (s.type === 'send_email' ? i : -1)).filter((i) => i >= 0);
  if (sends.length > 1) {
    const between = w.steps.slice(sends[0] + 1, sends[1]);
    if (!between.some((s) => s.type === 'branch_on_response')) out.push({ severity: 'high', message: 'A follow-up email is sent without checking for a response first: people who replied or unsubscribed will still get it.' });
    if (!between.some((s) => (s.type === 'wait' || s.type === 'wait_for_reply') && ((s.days ?? 0) >= 2 || s.value === 'until_return'))) out.push({ severity: 'medium', message: 'Follow-ups less than two days apart feel like pressure and raise complaints.' });
  }
  const br = w.steps.find((s) => s.type === 'branch_on_response');
  if (br) {
    const u = br.branches?.unsubscribed ?? [];
    if (!u.some((s) => s.type === 'stop') || !u.some((s) => (s.type === 'add_tag' && /unsub|suppress|do not/i.test(s.tag ?? '')) || (s.type === 'update_field'))) out.push({ severity: 'high', message: 'The Unsubscribed branch must stop the sequence and mark the contact (tag or field) so nothing emails them again.' });
    if (!(br.branches?.interested ?? []).some((s) => s.type === 'create_deal' || s.type === 'notify' || s.type === 'create_task')) out.push({ severity: 'medium', message: 'Interested contacts should create an opportunity or notify the sales rep.' });
    if (!(br.branches?.out_of_office ?? []).some((s) => s.type === 'wait')) out.push({ severity: 'low', message: 'Out-of-office contacts should wait until they return.' });
    if (!(br.branches?.invalid ?? []).some((s) => s.type === 'stop')) out.push({ severity: 'medium', message: 'Bounced addresses should be marked invalid and stopped.' });
  }
  if (w.trigger.type === 'field_updated' && all.some((s) => s.type === 'update_field' && s.field === w.trigger.field)) out.push({ severity: 'high', message: `The trigger fires when "${w.trigger.field}" changes and a step changes "${w.trigger.field}": every run will re-trigger the workflow (a loop).` });
  for (const s of all) if (s.type === 'send_email' && !s.template_id) out.push({ severity: 'high', message: 'A "Send email" step has no template.' });
  for (const s of all) if (s.type === 'webhook' && !s.url) out.push({ severity: 'medium', message: 'A webhook step has no URL.' });
  return out;
}

export function newRun(contactId: string, email: string, now: string): WfRun {
  return { contact_id: contactId, email, status: 'running', path: [0], branch: null, wait_until: null, steps_executed: 0, sent_at: null, log: [{ at: now, step: 'trigger', type: 'trigger', message: 'Enrolled', level: 'info' }] };
}

/** Advance every run that is due. Mutates exec; side effects go through the host. */
export function tick(w: Workflow, exec: WfExec, host: WfHost): { advanced: number } {
  let advanced = 0;
  const now = at(host);
  for (const run of exec.runs) {
    if (run.status === 'completed' || run.status === 'stopped' || run.status === 'failed') continue;
    if (run.status === 'waiting') {
      // a wait for a reply ends early when the reply arrives
      const ws = stepAt(w, run.path);
      const replied = ws?.type === 'wait_for_reply' && !!run.sent_at && !!host.responseSince(run.contact_id, run.sent_at);
      if (run.wait_until && run.wait_until > now && !replied) continue;
      run.status = 'running'; run.wait_until = null;
      const n = nextPath(w, run.path);
      if (!n) { finish(run, now, 'completed', 'Reached the end of the workflow'); continue; }
      run.path = n;
    }
    let guard = 0;
    while (run.status === 'running') {
      if (++guard > LIMITS.stepsPerRunPerTick) { run.status = 'failed'; log(run, now, 'limit', 'limit', `Execution limit reached (${LIMITS.stepsPerRunPerTick} steps in one pass). The run was stopped to prevent a loop.`, 'error'); exec.errors.push(`Run for ${run.email} hit the execution limit.`); break; }
      const step = stepAt(w, run.path);
      if (!step) { finish(run, now, 'completed', 'Reached the end of the workflow'); break; }
      advanced++; run.steps_executed++;
      const c = host.contact(run.contact_id);
      if (!c) { run.status = 'failed'; log(run, now, step.id, 'error', 'The contact no longer exists (it may have been merged or deleted).', 'error'); break; }
      const go = () => { const n = nextPath(w, run.path); if (n) run.path = n; else finish(run, now, 'completed', 'Reached the end of the workflow'); };
      switch (step.type) {
        case 'check_email_valid': {
          const v = host.verify(c.email);
          host.setField(c.id, 'Email status', v);
          if (v === 'invalid') { host.addTag(c.id, 'Invalid email'); finish(run, now, 'stopped', `${c.email} is invalid; marked and stopped.`, step.id); }
          else { log(run, now, step.id, step.type, `Email ${v}.`, v === 'risky' ? 'warn' : 'info'); go(); }
          break;
        }
        case 'check_suppression':
          if (host.suppressed(c.email)) finish(run, now, 'stopped', `${c.email} is on the suppression list; not emailed.`, step.id);
          else { log(run, now, step.id, step.type, 'Not suppressed.', 'info'); go(); }
          break;
        case 'condition':
          if (test(c, step.field ?? '', step.op ?? 'equals', step.value)) { log(run, now, step.id, step.type, `Condition met (${step.field} = "${fieldValue(c, step.field ?? '')}").`, 'info'); go(); }
          else finish(run, now, 'stopped', `Condition not met (${step.field} is "${fieldValue(c, step.field ?? '')}").`, step.id);
          break;
        case 'send_email':
          if (!step.template_id) { run.status = 'failed'; log(run, now, step.id, 'error', 'No template selected for this email step.', 'error'); break; }
          host.queueSend(run, c.id, step.template_id, step.id);
          run.sent_at = now;
          log(run, now, step.id, step.type, 'Email queued for sending.', 'info');
          go();
          break;
        case 'wait': {
          let until: string;
          if (step.value === 'until_return') { const r = host.oooUntil(c.id); until = r && r > now ? r : now; }
          else until = addMs(now, ((step.days ?? 0) * 24 + (step.hours ?? 0)) * 3600000);
          if (until <= now) { log(run, now, step.id, step.type, 'No wait needed.', 'info'); go(); break; }
          run.status = 'waiting'; run.wait_until = until; log(run, now, step.id, step.type, `Waiting until ${until.slice(0, 16).replace('T', ' ')}.`, 'info');
          break;
        }
        case 'wait_for_reply':
          if (run.sent_at && host.responseSince(c.id, run.sent_at)) { log(run, now, step.id, step.type, 'Reply already received.', 'info'); go(); break; }
          run.status = 'waiting'; run.wait_until = addMs(now, (step.days ?? 2) * 86400000); log(run, now, step.id, step.type, `Waiting up to ${step.days ?? 2} days for a reply.`, 'info');
          break;
        case 'branch_on_response': {
          const g = groupOf(run.sent_at ? host.responseSince(c.id, run.sent_at) : null);
          run.branch = g;
          const list = step.branches?.[g] ?? [];
          log(run, now, step.id, step.type, `Response: ${GROUP_LABEL[g]}.${list.length ? '' : ' No steps for this route; continuing.'}`, 'info');
          if (list.length) run.path = [run.path[0], GROUPS.indexOf(g), 0]; else go();
          break;
        }
        case 'update_field':
          host.setField(c.id, step.field ?? '', step.value ?? ''); log(run, now, step.id, step.type, `${step.field} set to "${step.value}".`, 'info'); go(); break;
        case 'add_tag': host.addTag(c.id, step.tag ?? ''); log(run, now, step.id, step.type, `Tagged "${step.tag}".`, 'info'); go(); break;
        case 'create_task': host.createTask(c.id, step.title || 'Follow up', step.days ?? 1); log(run, now, step.id, step.type, `Task "${step.title}" created.`, 'info'); go(); break;
        case 'create_deal': host.createDeal(c.id, step.deal_stage ?? 'qualify'); log(run, now, step.id, step.type, 'Opportunity created.', 'info'); go(); break;
        case 'notify': host.notify(c.id, step.message || `Please follow up with ${c.first} ${c.last}`); log(run, now, step.id, step.type, 'Sales rep notified.', 'info'); go(); break;
        case 'webhook': {
          const res = host.webhook(step.url ?? '', step.credential, c.id);
          if (!res.ok) { run.status = 'failed'; log(run, now, step.id, 'error', `Webhook failed: HTTP ${res.status} ${res.message}`, 'error'); exec.errors.push(`Webhook ${res.status} for ${c.email}: ${res.message}`); }
          else { log(run, now, step.id, step.type, `Webhook delivered (HTTP ${res.status}).`, 'info'); go(); }
          break;
        }
        case 'stop': finish(run, now, 'stopped', 'Stopped by a Stop step.', step.id); break;
      }
    }
  }
  if (exec.runs.every((r) => r.status === 'completed' || r.status === 'stopped' || r.status === 'failed')) exec.status = exec.runs.some((r) => r.status === 'failed') && exec.runs.every((r) => r.status === 'failed') ? 'failed' : 'completed';
  return { advanced };
}

function log(run: WfRun, at: string, step: string, type: RunLog['type'], message: string, level: RunLog['level']) {
  run.log.push({ at, step, type, message, level }); if (run.log.length > 60) run.log.splice(1, run.log.length - 60);
}
function finish(run: WfRun, at: string, status: WfRun['status'], message: string, step = 'end') { run.status = status; run.wait_until = null; log(run, at, step, status === 'completed' ? 'stop' : 'stop', message, 'info'); }

/** The next instant any run in an execution needs attention. */
export function nextWake(exec: WfExec): string | null {
  const ws = exec.runs.filter((r) => r.status === 'waiting' && r.wait_until).map((r) => r.wait_until!) ;
  return ws.length ? ws.sort()[0] : null;
}

export function sandboxWebhook(url: string, credential: string | undefined): { ok: boolean; status: number; message: string } {
  let u: URL;
  try { u = new URL(url); } catch { return { ok: false, status: 400, message: 'Invalid URL.' }; }
  if (u.protocol !== 'https:') return { ok: false, status: 400, message: 'Only https webhooks are allowed.' };
  if (!u.hostname.endsWith('.example')) return { ok: false, status: 403, message: 'Blocked by the sandbox: the Lab never calls real external services. Use a .example endpoint.' };
  if (!credential) return { ok: false, status: 401, message: 'Missing API credential (Authorization header).' };
  if (credential !== SANDBOX_CREDENTIAL) return { ok: false, status: 401, message: 'Invalid or expired API credential.' };
  return { ok: true, status: 200, message: 'OK' };
}

/** A sensible starting workflow students can inspect (offered in Guided Practice only). */
export function exampleWorkflow(templateId: string | undefined, followUpId: string | undefined): Workflow {
  const id = (n: string) => n;
  return {
    name: 'Outreach with response routing', status: 'draft', trigger: { type: 'campaign_enrolled' },
    steps: [
      { id: id('s1'), type: 'check_email_valid' }, { id: id('s2'), type: 'check_suppression' },
      { id: id('s3'), type: 'send_email', template_id: templateId },
      { id: id('s4'), type: 'wait_for_reply', days: 3 },
      { id: id('s5'), type: 'branch_on_response', branches: {
        interested: [{ id: 'b1', type: 'create_deal', deal_stage: 'qualify' }, { id: 'b2', type: 'notify', message: 'Interested prospect: reply personally today' }, { id: 'b3', type: 'stop' }],
        objection: [{ id: 'b4', type: 'add_tag', tag: 'Objection' }, { id: 'b5', type: 'create_task', title: 'Handle objection personally', days: 1 }, { id: 'b6', type: 'stop' }],
        out_of_office: [{ id: 'b7', type: 'wait', value: 'until_return' }, { id: 'b7b', type: 'send_email', template_id: followUpId ?? templateId }, { id: 'b7c', type: 'stop' }],
        unsubscribed: [{ id: 'b8', type: 'add_tag', tag: 'Unsubscribed' }, { id: 'b9', type: 'stop' }],
        invalid: [{ id: 'b10', type: 'add_tag', tag: 'Invalid email' }, { id: 'b11', type: 'stop' }],
        not_interested: [{ id: 'b12', type: 'add_tag', tag: 'Not interested' }, { id: 'b13', type: 'stop' }],
        no_response: [{ id: 'b14', type: 'send_email', template_id: followUpId ?? templateId }, { id: 'b15', type: 'stop' }],
      } },
    ],
  };
}
