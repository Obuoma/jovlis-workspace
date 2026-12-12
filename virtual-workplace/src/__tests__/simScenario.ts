/**
 * Test driver: performs the Section 28 CRM & Sales scenario the way a student would, through the same
 * operations the application screens call. Used by the automated tests only (never shipped as a shortcut).
 */
import type { Rec, WorkplaceStore } from '../workplace/store';
import { addDays, partsIn, zoned, type CalEvent, type Contact, type Deal, type DriveFile, type Email } from '../workplace/model';
import { saveEvent, sendEmail } from '../workplace/actions';
import { importCsv, mergeAll, suppressFromCsv, suppressOptOuts } from '../sim/ops';
import { exampleReply } from '../sim/rubric';
import { requiredRecords } from '../sim/deliverability';
import { exampleWorkflow } from '../sim/workflow';
import type { SimEngine } from '../sim/engine';
import type { Campaign, EmailTemplate, Intent, Persona, Segment, Workflow } from '../sim/types';

type SimEmail = Email & { sim?: { persona_id?: string; intent?: Intent; brief?: string } };
const file = (ws: WorkplaceStore, name: string) => ws.list<DriveFile>('file').find((f) => f.data.name === name)!.data.content;

export const GOOD_TEMPLATE: EmailTemplate = {
  name: 'Expo follow-up', purpose: 'outreach', format: 'plain', ab_split: true,
  variants: [
    { key: 'A', subject: 'Dispatch and delivery tracking at {{company|your team}}', preview: 'Following up from the Logistics Expo', body: 'Hi {{first_name|there}},\n\nThanks for stopping by at the Logistics Expo. Many {{industry|operations}} teams in {{country|your region}} tell us manual dispatch planning, delivery tracking for customers and weekly reporting take hours every week.\n\nLumenFlow automates dispatch, live delivery status and operations dashboards. Would a 20-minute call next week be useful to see whether it fits {{company|your team}}?\n\n{{sender_name}}\n\nIf you would rather not hear from us, unsubscribe here: {{unsubscribe_link}}' },
    { key: 'B', subject: 'Fewer late deliveries at {{company|your team}}?', preview: 'A question after the Logistics Expo', body: 'Hi {{first_name|there}},\n\nAt the Logistics Expo a lot of {{industry|operations}} leaders mentioned late deliveries, stock levels that never match the system, and slow proof of delivery and invoicing.\n\nLumenFlow gives your team live tracking, route planning and reports without spreadsheets. Would you be open to a short call to compare notes?\n\n{{sender_name}}\n\nTo opt out of these emails: {{unsubscribe_link}}' },
  ],
};
export const ICP_SEGMENT: Segment = {
  name: 'Expo ICP: ops leaders, 50-1000 staff', match: 'all', rules: [
    { field: 'custom.Industry', op: 'in', value: 'Logistics;Wholesale distribution;Manufacturing' },
    { field: 'custom.Employees', op: 'gte', value: '50' }, { field: 'custom.Employees', op: 'lte', value: '1000' },
    { field: 'custom.Country', op: 'in', value: 'Nigeria;Ghana;Kenya;South Africa;United Kingdom' },
    { field: 'title', op: 'contains', value: 'manager;head;director;chief;founder' },
    { field: 'custom.Email status', op: 'equals', value: 'valid' },
    { field: 'tags', op: 'not_tag', value: 'Invalid email' },
    { field: 'suppressed', op: 'equals', value: 'no' },
  ],
};

export async function prepareData(engine: SimEngine) {
  const ws = engine.ws;
  const brief = ws.list<SimEmail>('email').find((e) => e.data.sim?.brief)!;
  await ws.save([ws.patch(brief, { read: true })]);
  const imp = await importCsv(ws, file(ws, 'Logistics Expo leads.csv'), { owner: 'You' });
  await engine.processDue();
  await mergeAll(ws);
  await engine.verifyContacts();
  for (const k of ['tag_invalid', 'phones', 'names', 'stage_lead'] as const) await engine.bulkContacts(k);
  await suppressFromCsv(engine, file(ws, 'Old suppression list.csv'), 'Old suppression list');
  await suppressOptOuts(engine);
  return imp;
}

export async function buildCampaign(engine: SimEngine, o: { dailyLimit?: number } = {}) {
  const ws = engine.ws;
  const seg = ws.draft<Segment>('crm', 'segment', ICP_SEGMENT);
  const tpl = ws.draft<EmailTemplate>('crm', 'email_template', GOOD_TEMPLATE);
  const fu = ws.draft<EmailTemplate>('crm', 'email_template', { ...GOOD_TEMPLATE, name: 'Expo follow-up 2', purpose: 'follow_up', ab_split: false, variants: [{ key: 'A', subject: 'Re: dispatch at {{company|your team}}', preview: '', body: 'Hi {{first_name|there}},\n\nA quick follow-up in case my last email got buried. If delivery tracking or weekly reporting is a headache for your team, would a short call help?\n\n{{sender_name}}\n\nUnsubscribe: {{unsubscribe_link}}' }] });
  await ws.save([seg, tpl, fu]);
  const d = engine.domain()!;
  await engine.saveDns(requiredRecords(d.data.domain).map(({ type, host, value }) => ({ type, host, value })));
  const wf = ws.draft<Workflow>('crm', 'workflow', exampleWorkflow(tpl.id, fu.id));
  await ws.save([wf]);
  const camp = ws.draft<Campaign>('crm', 'campaign', { name: 'Logistics Expo outreach', segment_id: seg.id, workflow_id: wf.id, template_id: tpl.id, mailbox_id: engine.mailbox()!.id, daily_limit: o.dailyLimit ?? 20, status: 'draft', launched_at: null, deliveries: [], diagnostics: [] });
  await ws.save([camp]);
  return { segId: seg.id, tplId: tpl.id, wfId: wf.id, campId: camp.id };
}

export function personaReplies(ws: WorkplaceStore) {
  return ws.list<SimEmail>('email').filter((e) => e.data.folder === 'inbox' && e.data.sim?.intent && e.data.sim.persona_id);
}

/** Answer every reply that is still waiting, the way a careful student would. */
export async function answerAll(engine: SimEngine) {
  const ws = engine.ws; let n = 0;
  for (const e of personaReplies(ws)) {
    const p = ws.get(e.data.sim!.persona_id!) as Rec<Persona>;
    if (!p.data.state.awaiting_reply_since) continue;
    const intent = p.data.state.last_intent!;
    const contact = ws.list<Contact>('contact').find((c) => c.data.email.toLowerCase() === p.data.true_email.toLowerCase());
    // CRM first, as the coaching asks
    if (intent === 'unsubscribe' || intent === 'complaint') await engine.suppress([{ email: p.data.true_email, reason: intent === 'complaint' ? 'complaint' : 'unsubscribed', source: 'Reply' }]);
    if (contact && ['positive_interest', 'info_request', 'appointment_request', 'pricing_objection', 'supplier_objection', 'meeting_question'].includes(intent) && !ws.list<Deal>('deal').some((d) => d.data.contact_id === contact.id)) {
      await ws.save([ws.draft<Deal>('crm', 'deal', { name: `${p.data.company} · LumenFlow`, company_id: contact.data.company_id ?? null, contact_id: contact.id, value: 7200, currency: 'USD', stage: 'qualify', close_date: addDays(engine.now().slice(0, 10), 45), pipeline: 'New business' })]);
    }
    if (contact && ['future_interest', 'out_of_office'].includes(intent)) await ws.save([ws.draft('projects', 'task', { title: `Follow up: ${p.data.first} ${p.data.last}`, project_id: null, status: 'todo', priority: 'medium', assignee: 'You', due: addDays(engine.now().slice(0, 10), 30), subtasks: [], depends_on: [], comments: [], contact_id: contact.id })]);
    if (contact && (intent === 'not_interested' || intent === 'wrong_contact' || intent === 'referral')) await ws.save([ws.draft('crm', 'note', { target_id: contact.id, body: `Replied: ${intent.replace(/_/g, ' ')}`, author: 'You' })]);
    if (intent === 'out_of_office') continue;
    const body = exampleReply({ persona: p.data, intent, studentName: 'Chidi' }).split('\n\n').map((x) => `<p>${x}</p>`).join('');
    const r = await sendEmail(ws, { to: [e.data.from.email], cc: [], subject: e.data.subject.startsWith('Re:') ? e.data.subject : `Re: ${e.data.subject}`, body, thread_id: e.data.thread_id, in_reply_to: e.id, attachments: [] });
    if (r.ok) n++;
    await engine.processDue();
    if (['appointment_request', 'positive_interest', 'meeting_question'].includes(intent) && !ws.list<CalEvent>('event').some((x) => x.data.attendees.includes(p.data.true_email))) await bookMeeting(engine, p);
  }
  return n;
}

export async function bookMeeting(engine: SimEngine, p: Rec<Persona>) {
  const tz = p.data.tz; let date = partsIn(engine.now(), tz).date;
  for (let i = 0; i < 10; i++) { date = addDays(date, 1); const dow = new Date(`${date}T12:00:00Z`).getUTCDay(); if (i >= 1 && p.data.availability.days.includes(dow === 0 ? 7 : dow)) break; }
  const start = zoned(date, p.data.availability.from, tz);
  const end = new Date(new Date(start).getTime() + 30 * 60000).toISOString();
  const id = await saveEvent(engine.ws, { title: `LumenFlow intro: ${p.data.company}`, start, end, attendees: ['ea@kestrelvine.example', p.data.true_email], busy: true, location: 'Video call' });
  await engine.processDue();
  return id;
}
