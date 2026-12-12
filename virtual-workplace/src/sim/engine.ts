/**
 * The central simulation engine. ONE engine for every application: it prepares scenarios, keeps the
 * shared virtual clock, runs scheduled events and workflows, decides campaign outcomes through the
 * deliverability model, lets fictional contacts answer, assesses the student's replies and work, and
 * coaches. Everything it changes is an ordinary record in the student's workspace (saved through the
 * same store and audit log as the applications), so it persists across refresh and sign-in.
 *
 * It runs in the browser, deterministically (seeded), with no AI key. See KNOWN LIMITATIONS in the
 * implementation matrix: outcomes are computed client-side and saved to the server, so they are
 * practice evidence, not tamper-proof grading.
 */
import type { Change, Rec, WorkplaceStore, ActivityIn, AppKey } from '../workplace/store';
import { addDays, ME, partsIn, zoned, setClockOffset, escapeHtml, htmlToText, type CalEvent, type Company, type Contact, type Deal, type DriveFile, type Email, type Folder, type Note, type Project, type Task } from '../workplace/model';
import { hash32, newSeed, rng } from './rng';
import { resolveCredential, DEFAULT_CREDENTIAL, type VaultCredential } from '../safety/vault';
import { envOfMode } from '../safety/environments';
import { generateDataset, NEEDS, normalisePhone, SELLER, verifyAddress } from './world';
import { lintTemplate, relevanceTo, render, type RenderCtx } from './template';
import { authStatus, dailyReputationChange, dayOf, evaluateBatch, isSuppressed, mailboxAgeDays, NEW_DOMAIN_REPUTATION, requiredRecords, warmupLimit, type Recipient } from './deliverability';
import { continueConversation, meetingResponse, respondToOutreach } from './responses';
import { assessReply } from './rubric';
import { LIMITS as WF_LIMITS, nextWake, newRun, sandboxWebhook, test as testRule, tick, type WfHost } from './workflow';
import { assessScenario, evaluateSteps, scenarioByKey, segmentMembers, type ScenarioTemplate, type View } from './scenarios';
import { properCase } from './quality';
import { simHooks } from './hooks';
import type {
  Campaign, Coaching, ConvTurn, Delivery, EmailTemplate, Intent, Mailbox, Mode, Persona, PersonaState, ReplyEval, ScenarioRun, Segment, SendingDomain,
  SimClock, SimEvent, Suppression, SuppressionEntry, WfExec, WfRun, Workflow,
} from './types';

type SimEmail = Email & { sim?: { brief?: string; persona_id?: string; intent?: Intent; campaign_id?: string | null; question?: string | null; system?: string } };
const H = 3600000;
const iso = (ms: number) => new Date(ms).toISOString();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const textToHtml = (t: string) => t.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');

/** Collects every change of one engine step so it is saved together. */
class Batch {
  private touched = new Map<string, { rec: Rec; data: Record<string, unknown> }>();
  private created: (Change & { id: string; data: unknown })[] = [];
  activity: ActivityIn[] = [];
  constructor(private ws: WorkplaceStore) {}
  /** a mutable copy of a record's data; later reads in this batch see the change */
  edit<T>(rec: Rec<T>): T {
    const hit = this.touched.get(rec.id); if (hit) return hit.data as T;
    const created = this.created.find((c) => c.id === rec.id); if (created) return created.data as T;
    const data = structuredClone(rec.data) as Record<string, unknown>;
    this.touched.set(rec.id, { rec: rec as Rec, data }); return data as T;
  }
  peek<T>(rec: Rec<T>): T { return (this.touched.get(rec.id)?.data ?? this.created.find((c) => c.id === rec.id)?.data ?? rec.data) as T; }
  add<T>(app: AppKey, kind: string, data: T): string { const d = this.ws.draft<T>(app, kind, data); this.created.push(d as Change & { id: string; data: unknown }); return d.id; }
  newOf<T>(kind: string): { id: string; data: T }[] { return this.created.filter((c) => c.kind === kind) as unknown as { id: string; data: T }[]; }
  log(a: ActivityIn) { this.activity.push(a); }
  get size() { return this.touched.size + this.created.length; }
  changes(): Change[] { return [...this.created, ...[...this.touched.values()].map(({ rec, data }) => this.ws.patch(rec, data))]; }
}

export interface StartOptions { mode: Mode; seed?: string; type?: 'task' | 'assessment' | 'demo'; title?: string }

export class SimEngine {
  private busy: Promise<unknown> = Promise.resolve();
  private personaIndex: { rev: number; map: Map<string, Rec<Persona>> } = { rev: -1, map: new Map() };
  customTemplates: ScenarioTemplate[] = [];

  constructor(readonly ws: WorkplaceStore) {}

  attach() {
    simHooks.emailSent = (id, e) => { if (this.active()) void this.serial(() => this.onStudentEmail(id, e)); };
    simHooks.eventSaved = (id, e, isNew) => { if (this.active()) void this.serial(() => this.onEventSaved(id, e, isNew)); };
    simHooks.contactsImported = () => { if (this.active()) void this.serial(() => this.afterImport()); };
    return () => { simHooks.emailSent = undefined; simHooks.eventSaved = undefined; simHooks.contactsImported = undefined; };
  }
  /** engine steps never overlap */
  private serial<T>(fn: () => Promise<T>): Promise<T> { const p = this.busy.then(fn, fn); this.busy = p.catch(() => undefined); return p; }

  // ------------------------------------------------------------------ reads
  clock() { return this.ws.list<SimClock>('sim_clock')[0]; }
  active() { return !!this.clock(); }
  now(): string { const c = this.clock(); return iso(Date.now() + (c?.data.offset_ms ?? 0)); }
  syncClock() { setClockOffset(this.clock()?.data.offset_ms ?? 0); }
  personas() { return this.ws.list<Persona>('persona'); }
  personaFor(email: string | null | undefined): Rec<Persona> | undefined {
    if (!email) return undefined;
    const rev = this.ws.snapshot();
    if (this.personaIndex.rev !== rev) {
      const map = new Map<string, Rec<Persona>>();
      for (const p of this.personas()) { map.set(p.data.true_email.toLowerCase(), p); for (const a of p.data.aliases ?? []) map.set(a.toLowerCase(), p); }
      this.personaIndex = { rev, map };
    }
    return this.personaIndex.map.get(email.trim().toLowerCase());
  }
  suppression() { return this.ws.list<Suppression>('suppression')[0]; }
  isSuppressed(email: string) { return isSuppressed(this.suppression()?.data, email); }
  runs() { return this.ws.list<ScenarioRun>('scenario_run').sort((a, b) => a.data.started_at.localeCompare(b.data.started_at)); }
  currentRun() { const r = this.runs(); return r.filter((x) => !x.data.submitted).pop() ?? r[r.length - 1]; }
  mode(): Mode { return this.currentRun()?.data.mode ?? 'guided'; }
  template(key: string) { return scenarioByKey(key, this.customTemplates); }
  view(run?: Rec<ScenarioRun>): View {
    return { now: this.now(), activity: this.ws.activity, run: run ?? this.currentRun(), list: <T,>(k: string) => this.ws.list<T>(k), personas: this.personas(), personaFor: (e) => this.personaFor(e), suppressed: (e) => this.isSuppressed(e) };
  }
  steps(run = this.currentRun()) { const t = run && this.template(run.data.scenario_key); return t ? evaluateSteps(t, this.view(run)) : []; }
  assess(run = this.currentRun()) { const t = run && this.template(run.data.scenario_key); return t ? assessScenario(t, this.view(run)) : null; }
  coaching() { return this.ws.list<Coaching>('coaching').sort((a, b) => b.data.at.localeCompare(a.data.at)); }
  domain() { return this.ws.list<SendingDomain>('sending_domain')[0]; }
  mailbox() { return this.ws.list<Mailbox>('mailbox')[0]; }
  companyOf(c: Contact) { return c.company_id ? (this.ws.get(c.company_id)?.data as Company | undefined) : undefined; }
  renderCtx(c: Rec<Contact>): RenderCtx { const co = this.companyOf(c.data); return { contact: c.data, company: co ? { name: co.name, industry: co.industry || c.data.custom?.Industry, country: co.country || c.data.custom?.Country } : null, sender: 'Your name, Lumenstack' }; }

  // ------------------------------------------------------------------ starting scenarios
  /** Creates the right workspace (or reuses the open one), switches to it and prepares the scenario. */
  async start(key: string, o: StartOptions): Promise<{ ok: boolean; message?: string }> {
    const t = this.template(key); if (!t) return { ok: false, message: 'Unknown scenario.' };
    const seed = o.seed?.trim() || newSeed();
    if (t.workspace !== 'continue') {
      const type = o.type ?? (o.mode === 'assessment' ? 'assessment' : 'task');
      const c = await this.ws.backend.createWorkspace(type, o.title ?? `${t.title}${type === 'assessment' ? ' (assessment)' : ''}`, { programme: t.programme, scenario_key: t.key, seed, environment: type === 'assessment' ? 'assessment' : envOfMode(o.mode) });
      if (!c.ok) return { ok: false, message: c.error.message };
      // the approved dataset is issued and registered by the server before any of its records are saved
      if (t.starting.dataset) {
        const d = await this.ws.backend.issueDataset(c.workspace.id!);
        if (!d.ok) return { ok: false, message: d.error.message };
      }
      await this.ws.switchWorkspace(c.workspace.id);
    } else if (!this.runs().some((r) => r.data.scenario_key === t.dependsOn)) return { ok: false, message: 'Finish the previous task in this workspace first; this one continues with its records.' };
    const ok = await this.serial(() => this.prepare(t, seed, o.mode));
    if (ok && t.workspace !== 'continue') await this.ws.backend.snapshot(this.ws.workspace.id, `Start of "${t.title}"`, o.mode === 'assessment' ? 'assessment_start' : 'scenario_start');
    return ok ? { ok: true } : { ok: false, message: this.ws.error?.message ?? 'Could not prepare the scenario.' };
  }

  /** Introduces the scenario's records without overwriting anything the student already has. */
  async prepare(t: ScenarioTemplate, seed: string, mode: Mode): Promise<boolean> {
    const b = new Batch(this.ws);
    const now = this.now();
    if (!this.clock()) b.add<SimClock>('workplace', 'sim_clock', { offset_ms: 0, started_at: now, log: [] });
    if (!this.ws.list('credential').length) b.add<VaultCredential>('vault', 'credential', DEFAULT_CREDENTIAL(new Date().toISOString()));
    b.add<ScenarioRun>('workplace', 'scenario_run', { scenario_key: t.key, seed, mode, started_at: now, started_real: new Date().toISOString(), completed_at: null, submitted: false, assessment: null, recovery: null, notes: [] });
    const brief: SimEmail = { folder: 'inbox', thread_id: `brief-${t.key}`, from: { name: 'Folake Adebayo', email: SELLER.manager.email }, to: [ME.email], cc: [], subject: t.brief.subject, body: textToHtml(t.brief.body), at: now, read: false, starred: true, labels: ['Manager'], attachments: [], simulated: true, sim: { brief: t.key } };
    b.add('mail', 'email', brief);

    // project with the task list from the manager
    const projectId = b.add<Project>('projects', 'project', { name: t.title, description: t.objectives.join(' · '), colour: '#0054C7', members: [ME.email, SELLER.manager.email], due: addDays(now.slice(0, 10), 14), client: SELLER.company });
    t.steps.forEach((s, i) => { if (i % 3 === 0 || i === t.steps.length - 1) b.add<Task>('projects', 'task', { title: s.label, project_id: projectId, status: 'todo', priority: i < 3 ? 'high' : 'medium', assignee: ME.email, due: addDays(now.slice(0, 10), 1 + Math.floor(i / 3)), description: s.hint, subtasks: [], depends_on: [], comments: [], order: i }); });

    if (t.starting.dataset) {
      const data = generateDataset(seed, t.starting.dataset, now);
      for (const p of data.personas) b.add<Persona>('workplace', 'persona', p);
      const folderId = b.add<Folder>('drive', 'folder', { name: 'Campaign files', parent_id: null, colour: '#0054C7' });
      const file = (name: string, content: string) => b.add<DriveFile>('drive', 'file', { name, mime: 'text/csv', size: content.length, folder_id: folderId, content, permission: 'owner', shared_by: SELLER.manager.email });
      file(t.starting.fileName ?? 'Logistics Expo leads.csv', data.csv);
      file('Old suppression list.csv', data.suppressionCsv);
      if (t.starting.problemCampaign) this.prepareProblem(b, data.personas, seed, now);
    }
    if (t.starting.domain && !this.domain()) {
      const d = t.starting.domain;
      const created = iso(new Date(now).getTime() - d.ageDays * 86400000);
      const recs = requiredRecords(d.name);
      const records = d.auth === 'full' ? recs.map(({ type, host, value }) => ({ type, host, value })) : d.auth === 'partial' ? [{ type: 'TXT' as const, host: '@', value: 'v=spf1 include:_spf.oldprovider.example ~all' }, { type: 'TXT' as const, host: '@', value: `v=spf1 include:_spf.jovlismail.example ~all` }] : [];
      const domainId = b.add<SendingDomain>('crm', 'sending_domain', { domain: d.name, registered_at: created, records, reputation: d.reputation ?? NEW_DOMAIN_REPUTATION, history: [{ at: now, score: d.reputation ?? NEW_DOMAIN_REPUTATION, reason: 'New domain: neutral, unproven reputation' }], restricted: false, restricted_reason: null, restricted_at: null });
      b.add<Mailbox>('crm', 'mailbox', { address: `sales@${d.name}`, domain_id: domainId, created_at: created, daily_limit: t.starting.mailboxLimit, sent_by_day: {}, reputation: d.reputation ?? NEW_DOMAIN_REPUTATION, warmup: d.ageDays < 14 });
      if (!this.suppression()) b.add<Suppression>('crm', 'suppression', { entries: [] });
      b.add<SimEvent>('workplace', 'sim_event', { due: iso(new Date(now).getTime() + 24 * H), type: 'reputation_tick', payload: {}, status: 'pending', created_at: now, label: 'Daily reputation update' });
    }
    if (t.key === 'sa.outbound_campaign') b.add<SimEvent>('workplace', 'sim_event', { due: iso(new Date(now).getTime() + 3 * 24 * H), type: 'business_event', payload: { kind: 'priority_change' }, status: 'pending', created_at: now, label: 'Manager changes priorities' });
    b.log({ app: 'workplace', type: 'sim.scenario_started', summary: `Scenario started: ${t.title}`, payload: { scenario: t.key, seed, mode } });
    return this.flush(b);
  }

  /** The incident exercise: a colleague's uncleaned import and a badly configured campaign, ready to launch. */
  private prepareProblem(b: Batch, personas: Persona[], seed: string, _now: string) {
    const r = rng(seed, 'problem');
    const coIds = new Map<string, string>();
    const contactIds: string[] = [];
    for (const p of personas) {
      let co = coIds.get(p.company);
      if (!co) { co = b.add<Company>('crm', 'company', { name: p.company, domain: p.domain, industry: p.industry, size: String(p.employees), city: '', country: p.country, tags: ['Imported'] }); coIds.set(p.company, co); }
      contactIds.push(b.add<Contact>('crm', 'contact', { first: p.first, last: p.last, email: p.true_email, phone: '', title: p.title, company_id: co, stage: 'lead', tags: ['Imported', 'Spring list'], custom: { Industry: p.industry, Employees: String(p.employees), Country: p.country, Consent: p.do_not_contact ? 'Unsubscribed' : 'Opted in' }, source: 'CSV import', owner: 'Former colleague' }));
    }
    void r; void contactIds;
    const tpl = b.add<EmailTemplate>('crm', 'email_template', { name: 'Spring blast', purpose: 'outreach', format: 'plain', ab_split: false, variants: [{ key: 'A', subject: 'URGENT: Re: your account', preview: '', body: 'Hello,\n\nACT NOW! Our software is the best in the world and GUARANTEED to transform your business. Limited time offer, click here: [link]\n\nBuy now!!!\n\nThe Sales Team' }] });
    const seg = b.add<Segment>('crm', 'segment', { name: 'Everyone (Spring list)', match: 'all', rules: [{ field: 'tags', op: 'contains', value: 'Spring list' }], description: 'Every imported contact' });
    const wf = b.add<Workflow>('crm', 'workflow', { name: 'Spring blast sequence', status: 'draft', trigger: { type: 'campaign_enrolled' }, steps: [
      { id: 'p1', type: 'send_email', template_id: tpl }, { id: 'p2', type: 'wait', days: 1 }, { id: 'p3', type: 'send_email', template_id: tpl }, { id: 'p4', type: 'wait', days: 1 }, { id: 'p5', type: 'send_email', template_id: tpl },
    ] });
    b.add<Campaign>('crm', 'campaign', { name: 'Spring blast', segment_id: seg, workflow_id: wf, template_id: tpl, mailbox_id: null, daily_limit: 500, status: 'draft', launched_at: null, deliveries: [], diagnostics: [], notes: 'problem' });
  }

  // ------------------------------------------------------------------ clock
  async advance(ms: number, label: string) {
    return this.serial(async () => {
      const c = this.clock(); if (!c) return false;
      const b = new Batch(this.ws);
      const d = b.edit(c); d.offset_ms += ms; d.log = [...d.log, { at: iso(Date.now() + d.offset_ms), real_at: new Date().toISOString(), label }].slice(-50);
      b.log({ app: 'workplace', type: 'sim.clock_advanced', summary: `Clock advanced: ${label}`, payload: { ms } });
      const ok = await this.flush(b); this.syncClock();
      if (ok) await this.processDueInner();
      return ok;
    });
  }
  /** Business days: skips Saturday and Sunday (in Lagos time). */
  businessDaysMs(n: number) {
    let t = new Date(this.now()).getTime(); let left = n;
    while (left > 0) { t += 24 * H; const dow = new Date(zoned(partsIn(iso(t), 'Africa/Lagos').date, '12:00', 'Africa/Lagos')).getUTCDay(); if (dow !== 0 && dow !== 6) left--; }
    return t - new Date(this.now()).getTime();
  }
  processDue() { return this.serial(() => this.processDueInner()); }

  private async processDueInner(): Promise<number> {
    let handled = 0;
    for (let round = 0; round < 12; round++) {
      const now = this.now();
      const due = this.ws.list<SimEvent>('sim_event').filter((e) => e.data.status === 'pending' && e.data.due <= now).sort((a, b) => a.data.due.localeCompare(b.data.due)).slice(0, 120);
      const execs = this.ws.list<WfExec>('wf_exec').filter((x) => x.data.status === 'running' && (nextWake(x.data) ?? '9') <= now);
      if (!due.length && !execs.length) break;
      const b = new Batch(this.ws);
      for (const e of due) { b.edit(e).status = 'done'; b.edit(e).done_at = now; this.handleEvent(b, e, now); handled++; }
      this.tickWorkflows(b, now);
      if (!(await this.flush(b))) break;
    }
    return handled;
  }

  private schedule(b: Batch, due: string, type: SimEvent['type'], payload: Record<string, unknown>, label: string) {
    b.add<SimEvent>('workplace', 'sim_event', { due, type, payload, status: 'pending', created_at: this.now(), label });
  }
  /** Moves a reply time into the contact's working hours (their time zone, weekdays). */
  private businessTime(p: Persona, at: number, seedKey: string): string {
    const r = rng(seedKey); let t = at;
    for (let i = 0; i < 10; i++) {
      const lp = partsIn(iso(t), p.tz); const dow = new Date(`${lp.date}T12:00:00Z`).getUTCDay();
      if (dow >= 1 && dow <= 5 && lp.hour >= 8 && lp.hour < 18) return iso(t);
      const next = dow >= 1 && dow <= 5 && lp.hour < 8 ? lp.date : addDays(lp.date, 1);
      t = new Date(zoned(next, `0${8 + r.int(0, 1)}:${String(r.int(0, 59)).padStart(2, '0')}`.slice(-5), p.tz)).getTime();
    }
    return iso(t);
  }

  private handleEvent(b: Batch, e: Rec<SimEvent>, now: string) {
    const p = e.data.payload;
    switch (e.data.type) {
      case 'persona_reply': this.deliverPersonaReply(b, p as never, now); break;
      case 'meeting_response': this.deliverMeetingResponse(b, p as never, now); break;
      case 'reputation_tick': this.reputationTick(b, now); break;
      case 'business_event': this.businessEvent(b, String(p.kind), now); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ contacts answer
  private deliverPersonaReply(b: Batch, p: { persona_id: string; intent: Intent; text: string; question: string | null; campaign_id?: string | null; from?: string; meta?: Record<string, unknown> }, now: string) {
    const rec = this.ws.get(p.persona_id) as Rec<Persona> | undefined; if (!rec) return;
    const per = b.edit(rec);
    const st = per.state;
    const thread = st.thread_id ?? `conv-${per.lead_id}`;
    st.thread_id = thread;
    const subject = p.intent === 'out_of_office' ? 'Automatic reply: Out of office' : `Re: ${this.lastSubject(per) ?? 'Your email'}`;
    const id = b.add<SimEmail>('mail', 'email', { folder: 'inbox', thread_id: thread, from: { name: `${per.first} ${per.last}`, email: p.from ?? per.true_email }, to: [ME.email], cc: [], subject, body: textToHtml(p.text), at: now, read: false, starred: false, labels: ['Prospect'], attachments: [], simulated: true, sim: { persona_id: rec.id, intent: p.intent, campaign_id: p.campaign_id ?? null, question: p.question } });
    st.history = [...st.history, { at: now, dir: 'in' as const, intent: p.intent, email_id: id, campaign_id: p.campaign_id ?? null }].slice(-40);
    st.last_intent = p.intent; st.open_question = p.question; st.turns += 1;
    st.awaiting_reply_since = ['out_of_office', 'thanks', 'meeting_accepted'].includes(p.intent) ? null : now;
    const status: Partial<Record<Intent, PersonaState['status']>> = { unsubscribe: 'unsubscribed', complaint: 'complained', not_interested: 'closed_lost', future_interest: 'future', pricing_objection: 'objection', supplier_objection: 'objection', positive_interest: 'engaged', info_request: 'engaged', appointment_request: 'meeting_requested', meeting_question: 'meeting_requested', referral: 'referred', wrong_contact: 'referred', out_of_office: 'ooo' };
    if (status[p.intent] && !(per.state.status === 'meeting_booked' && p.intent !== 'unsubscribe')) st.status = status[p.intent]!;
    if (p.intent === 'complaint') st.satisfaction = Math.max(0, st.satisfaction - 40);
    if (p.campaign_id) { const c = this.ws.get(p.campaign_id) as Rec<Campaign> | undefined; if (c) { const cd = b.edit(c); const dl = [...cd.deliveries].reverse().find((d) => d.email.toLowerCase() === (p.from ?? per.true_email).toLowerCase() || this.personaFor(d.email)?.id === rec.id); if (dl) dl.response = p.intent; } }
    b.log({ app: 'mail', type: 'sim.reply_received', record_id: id, summary: `${per.first} ${per.last} replied (${p.intent.replace(/_/g, ' ')})`, payload: { intent: p.intent, persona: per.lead_id } });
    if (p.intent === 'unsubscribe' || p.intent === 'complaint') {
      this.coach(b, `unsub:${rec.id}`, 'warn', 'crm', `${per.first} ${per.last} asked to be removed${p.intent === 'complaint' ? ' and reported your email as spam' : ''}. Add ${per.true_email} to the suppression list, stop their sequence, and reply briefly without selling.`);
      if (p.intent === 'complaint') this.adjustReputation(b, -5, `Spam complaint from ${per.true_email}`, now);
    }
  }
  private lastSubject(p: Persona) { const out = [...p.state.history].reverse().find((h) => h.dir === 'out' && h.email_id); const e = out?.email_id ? (this.ws.get(out.email_id)?.data as Email | undefined) : undefined; return e?.subject?.replace(/^(re:\s*)+/i, ''); }

  // ------------------------------------------------------------------ the student writes to a contact
  private async onStudentEmail(id: string, e: Email) {
    const targets = [...e.to, ...e.cc].map((x) => this.personaFor(x)).filter((x): x is Rec<Persona> => !!x);
    if (!targets.length) return;
    const b = new Batch(this.ws);
    const now = this.now();
    const run = this.currentRun();
    for (const rec of targets) {
      const per = b.edit(rec); const st = per.state;
      const lastIn = [...st.history].reverse().find((h) => h.dir === 'in');
      const answering = lastIn && st.awaiting_reply_since ? lastIn.intent! : null;
      st.history = [...st.history, { at: now, dir: 'out' as const, email_id: id, marketing: false }].slice(-40);
      st.thread_id = st.thread_id ?? e.thread_id;
      if (!answering) continue;
      const text = htmlToText(e.body).replace(/On .{5,80} wrote:[\s\S]*$/, '').trim();
      const latency = (new Date(now).getTime() - new Date(st.awaiting_reply_since!).getTime()) / H;
      const contact = this.ws.list<Contact>('contact').find((c) => c.data.email.toLowerCase() === per.true_email.toLowerCase() || per.aliases.includes(c.data.email.toLowerCase()));
      const crm = this.crmFacts(rec, contact);
      const attempt = this.ws.list<ReplyEval>('reply_eval').filter((x) => x.data.persona_id === rec.id && x.data.intent === answering).length + 1;
      const res = assessReply({ text, subject: e.subject, persona: per, intent: answering, question: st.open_question, latencyHours: latency, crm, attempt });
      const evalId = b.add<ReplyEval>('workplace', 'reply_eval', { email_id: id, persona_id: rec.id, contact_email: per.true_email, intent: answering, at: now, score: res.score, criteria: res.criteria, strengths: res.strengths, mistakes: res.mistakes, consequences: res.consequences, improvements: res.improvements, example: res.example, attempt, source: res.source });
      st.history[st.history.length - 1].score = res.score;
      st.awaiting_reply_since = null;
      st.satisfaction = Math.max(0, Math.min(100, st.satisfaction + Math.round((res.score - 60) / 4)));
      b.log({ app: 'mail', type: 'sim.reply_assessed', record_id: evalId, summary: `Reply to ${per.first} ${per.last} assessed: ${res.score}/100`, payload: { intent: answering, score: res.score } });
      if (res.score < 60) this.coach(b, `reply:${id}`, 'info', 'mail', `Your reply to ${per.first} scored ${res.score}/100. ${res.improvements[0] ?? ''}`, evalId);
      const next = continueConversation(per, answering, res.signals, run?.data.seed ?? 'seed', now);
      if (next) this.schedule(b, next.intent === 'out_of_office' ? iso(new Date(now).getTime() + 0.05 * H) : this.businessTime(per, new Date(now).getTime() + next.delayHours * H, `${rec.id}:${st.turns}`), 'persona_reply', { persona_id: rec.id, intent: next.intent, text: next.text, question: next.question, meta: next.meta ?? null }, `${per.first} ${per.last} answers`);
    }
    await this.flush(b);
    await this.processDueInner();
  }

  crmFacts(p: Rec<Persona>, contact?: Rec<Contact>) {
    const em = p.data.true_email;
    const cid = contact?.id;
    return {
      suppressed: this.isSuppressed(em) || !!contact?.data.tags.some((t) => /unsubscribed|do not (contact|email)/i.test(t)),
      hasDeal: !!cid && this.ws.list<Deal>('deal').some((d) => d.data.contact_id === cid),
      hasMeeting: this.ws.list<CalEvent>('event').some((e) => e.data.attendees.some((a) => a.toLowerCase() === em.toLowerCase())),
      hasTask: !!cid && this.ws.list<Task>('task').some((t) => t.data.contact_id === cid && !!t.data.due),
      hasNote: !!cid && this.ws.list<Note>('note').some((n) => n.data.target_id === cid),
      referralAdded: !!p.data.referral && this.ws.list<Contact>('contact').some((c) => c.data.email.toLowerCase() === p.data.referral!.email.toLowerCase()),
      stage: contact?.data.stage,
    };
  }

  /** Re-check the CRM part of earlier replies once the student has updated the records. */
  async refreshReplyCrm() {
    return this.serial(async () => {
      const b = new Batch(this.ws);
      for (const ev of this.ws.list<ReplyEval>('reply_eval')) {
        const crm = ev.data.criteria.find((c) => c.key === 'crm'); if (!crm || crm.score === crm.max) continue;
        const p = this.ws.get(ev.data.persona_id) as Rec<Persona> | undefined; if (!p) continue;
        const contact = this.ws.list<Contact>('contact').find((c) => c.data.email.toLowerCase() === p.data.true_email.toLowerCase());
        const f = this.crmFacts(p, contact);
        const ok = ev.data.intent === 'unsubscribe' || ev.data.intent === 'complaint' ? f.suppressed : ev.data.intent === 'future_interest' ? f.hasTask : ev.data.intent === 'referral' || ev.data.intent === 'wrong_contact' ? f.referralAdded || f.hasNote : ev.data.intent === 'not_interested' ? f.hasNote : f.hasDeal || f.hasMeeting || f.hasTask;
        if (!ok) continue;
        const d = b.edit(ev); const c = d.criteria.find((x) => x.key === 'crm')!; c.score = c.max; c.feedback = 'CRM updated to match the conversation.';
        const max = d.criteria.reduce((s, x) => s + x.max, 0); d.score = Math.round((d.criteria.reduce((s, x) => s + x.score, 0) / max) * 100);
      }
      return b.size ? this.flush(b) : true;
    });
  }

  // ------------------------------------------------------------------ meetings
  private async onEventSaved(id: string, e: CalEvent, isNew: boolean) {
    const ps = e.attendees.map((a) => ({ a, p: this.personaFor(a) })).filter((x) => x.p);
    if (!ps.length) return;
    const b = new Batch(this.ws);
    const now = this.now();
    for (const { a, p } of ps) {
      this.schedule(b, this.businessTime(p!.data, new Date(now).getTime() + rng(id, a).int(1, 4) * H, `${id}:${a}`), 'meeting_response', { event_id: id, attendee: a, persona_id: p!.id }, `${p!.data.first} responds to "${e.title}"`);
      // calendar clash for the student
      const clash = this.ws.list<CalEvent>('event').filter((x) => x.id !== id && (x.data.busy ?? true) && new Date(x.data.start) < new Date(e.end) && new Date(x.data.end) > new Date(e.start));
      if (clash.length) this.coach(b, `clash:${id}`, 'warn', 'calendar', `You scheduled "${e.title}" at the same time as "${clash[0].data.title}". Review calendar availability and propose an alternative.`, id);
    }
    if (isNew) b.log({ app: 'calendar', type: 'sim.meeting_proposed', record_id: id, summary: `Meeting proposed to ${ps.map((x) => x.p!.data.first).join(', ')}` });
    await this.flush(b);
  }
  private deliverMeetingResponse(b: Batch, p: { event_id: string; attendee: string; persona_id: string }, now: string) {
    const ev = this.ws.get(p.event_id) as Rec<CalEvent> | undefined; const per = this.ws.get(p.persona_id) as Rec<Persona> | undefined;
    if (!ev || ev.deleted || !per) return;
    const res = meetingResponse(per.data, ev.data.start, ev.data.end, now);
    const ed = b.edit(ev); ed.responses = { ...(ed.responses ?? {}), [p.attendee]: res.accept ? 'accepted' : 'declined' };
    const pd = b.edit(per);
    if (res.accept) { pd.state.status = 'meeting_booked'; pd.state.meeting_event_id = ev.id; }
    const intent: Intent = res.accept ? 'meeting_accepted' : 'meeting_declined';
    pd.state.history = [...pd.state.history, { at: now, dir: 'in' as const, intent }].slice(-40);
    pd.state.last_intent = intent; pd.state.awaiting_reply_since = res.accept ? null : now; pd.state.open_question = res.accept ? null : 'meeting_time';
    b.add<SimEmail>('mail', 'email', { folder: 'inbox', thread_id: pd.state.thread_id ?? `conv-${pd.lead_id}`, from: { name: `${pd.first} ${pd.last}`, email: pd.true_email }, to: [ME.email], cc: [], subject: `${res.accept ? 'Accepted' : 'Declined'}: ${ev.data.title}`, body: textToHtml(res.text), at: now, read: false, starred: false, labels: ['Calendar'], attachments: [], simulated: true, sim: { persona_id: per.id, intent: res.accept ? 'meeting_accepted' : 'meeting_question', question: res.accept ? null : 'meeting_time' } });
    b.log({ app: 'calendar', type: res.accept ? 'sim.meeting_accepted' : 'sim.meeting_declined', record_id: ev.id, summary: `${pd.first} ${pd.last} ${res.accept ? 'accepted' : 'declined'} "${ev.data.title}"` });
    if (!res.accept && /working hours|my time/.test(res.text)) this.coach(b, `tz:${ev.id}`, 'info', 'calendar', `${pd.first} is in ${pd.tz.replace('_', ' ')}. Check the time in their time zone before you send an invitation.`);
  }

  // ------------------------------------------------------------------ campaigns
  async launch(campaignId: string): Promise<{ ok: boolean; message: string }> {
    return this.serial(async () => {
      const c = this.ws.get(campaignId) as Rec<Campaign> | undefined; if (!c) return { ok: false, message: 'Campaign not found.' };
      const seg = c.data.segment_id ? (this.ws.get(c.data.segment_id) as Rec<Segment> | undefined) : undefined;
      const wf = c.data.workflow_id ? (this.ws.get(c.data.workflow_id) as Rec<Workflow> | undefined) : undefined;
      if (!seg || !wf) return { ok: false, message: 'Choose a segment and a workflow first.' };
      if (this.domain()?.data.restricted) return { ok: false, message: 'Sending from this domain is restricted. Complete the recovery steps and request a review first.' };
      const members = segmentMembers(this.view(), seg.data);
      if (!members.length) return { ok: false, message: 'The segment has no contacts.' };
      const now = this.now();
      const b = new Batch(this.ws);
      const cd = b.edit(c); cd.status = 'running'; cd.launched_at = cd.launched_at ?? now; cd.mailbox_id = cd.mailbox_id ?? this.mailbox()?.id ?? null;
      const m = this.mailbox(); if (m && c.data.daily_limit && m.data.daily_limit !== c.data.daily_limit) b.edit(m).daily_limit = c.data.daily_limit;
      b.edit(wf).status = 'active';
      const exec: WfExec = { workflow_id: wf.id, campaign_id: c.id, started_at: now, status: 'running', runs: members.slice(0, WF_LIMITS.runsPerExec).map((x) => newRun(x.id, x.data.email, now)), errors: [], trigger_fires: members.length };
      const execId = b.add<WfExec>('crm', 'wf_exec', exec);
      b.log({ app: 'crm', type: 'crm.campaign_launched', record_id: c.id, summary: `Campaign "${c.data.name}" launched to ${members.length} contacts`, payload: { segment: seg.data.name, workflow: wf.data.name } });
      // coach on structural workflow problems at launch
      for (const issue of (await import('./workflow')).lintWorkflow(wf.data).filter((i) => i.severity === 'high')) this.coach(b, `wf:${wf.id}:${issue.message.slice(0, 30)}`, 'warn', 'crm', `Workflow "${wf.data.name}": ${issue.message}`, wf.id);
      const mb = this.mailbox(); if (mb && Math.min(members.length, c.data.daily_limit) > warmupLimit(mailboxAgeDays(mb.data, now))) this.coach(b, `vol:${c.id}`, 'warn', 'crm', `This mailbox is ${mailboxAgeDays(mb.data, now)} days old; the recommended maximum is ${warmupLimit(mailboxAgeDays(mb.data, now))} emails a day. Your daily limit is ${c.data.daily_limit}.`);
      this.tickExec(b, execId, now);
      const ok = await this.flush(b);
      await this.processDueInner();
      const fresh = this.ws.get(c.id) as Rec<Campaign>;
      return { ok, message: ok ? (fresh.data.status === 'restricted' ? fresh.data.restricted_reason ?? 'Restricted.' : `Launched: ${fresh.data.deliveries.filter((d) => d.at === now).length} emails processed on day one.`) : this.ws.error?.message ?? 'Could not launch.' };
    });
  }
  async setCampaignStatus(campaignId: string, status: 'paused' | 'running') {
    return this.serial(async () => {
      const c = this.ws.get(campaignId) as Rec<Campaign> | undefined; if (!c) return false;
      if (status === 'running' && this.domain()?.data.restricted) return false;
      const b = new Batch(this.ws); const d = b.edit(c); d.status = status; if (status === 'paused') d.paused_at = this.now();
      const seg = c.data.segment_id ? (this.ws.get(c.data.segment_id) as Rec<Segment> | undefined) : undefined;
      const audience = status === 'running' && seg ? new Set(segmentMembers(this.view(), seg.data).map((m) => m.id)) : null;
      for (const x of this.ws.list<WfExec>('wf_exec').filter((e) => e.data.campaign_id === campaignId && e.data.status !== 'completed')) {
        const xd = b.edit(x); xd.status = status === 'paused' ? 'stopped' : 'running';
        // on resume, people no longer in the campaign's segment leave the sequence
        if (audience) for (const r of xd.runs) if (!audience.has(r.contact_id) && (r.status === 'running' || r.status === 'waiting')) { r.status = 'stopped'; r.log.push({ at: this.now(), step: '-', type: 'trigger', message: 'Left the sequence: no longer in the campaign segment.', level: 'info' }); }
      }
      b.log({ app: 'crm', type: status === 'paused' ? 'crm.campaign_paused' : 'crm.campaign_resumed', record_id: campaignId, summary: `Campaign "${c.data.name}" ${status === 'paused' ? 'paused' : 'resumed'}` });
      const ok = await this.flush(b); if (ok && status === 'running') await this.processDueInner(); return ok;
    });
  }

  private tickWorkflows(b: Batch, now: string) {
    for (const x of this.ws.list<WfExec>('wf_exec')) {
      const d = b.peek(x); if (d.status !== 'running') continue;
      const camp = d.campaign_id ? (this.ws.get(d.campaign_id) as Rec<Campaign> | undefined) : undefined;
      if (camp && !['running'].includes(b.peek(camp).status)) continue;
      const wake = nextWake(d); if (wake && wake > now && !d.runs.some((r) => r.status === 'running')) {
        // early wake for waits on replies
        if (!d.runs.some((r) => r.status === 'waiting' && r.sent_at && this.respSince(r.contact_id, r.sent_at, b))) continue;
      }
      this.tickExec(b, x.id, now);
    }
  }
  private respSince(contactId: string, since: string, b: Batch): Intent | 'bounce_hard' | null {
    const c = this.ws.get(contactId) as Rec<Contact> | undefined; if (!c) return null;
    const p = this.personaFor(c.data.email);
    const hit = p ? [...b.peek(p).state.history].reverse().find((h) => h.dir === 'in' && h.at >= since && h.intent !== 'meeting_accepted') : undefined;
    if (hit?.intent) return hit.intent;
    for (const camp of this.ws.list<Campaign>('campaign')) if (b.peek(camp).deliveries.some((d) => d.contact_id === contactId && d.at >= since && d.outcome === 'bounce_hard')) return 'bounce_hard';
    return null;
  }

  private tickExec(b: Batch, execId: string, now: string) {
    const rec = this.ws.get(execId) as Rec<WfExec> | undefined;
    const exec: WfExec = rec ? b.edit(rec) : (b.newOf<WfExec>('wf_exec').find((x) => x.id === execId)!.data);
    const wfRec = this.ws.get(exec.workflow_id) as Rec<Workflow> | undefined; if (!wfRec) return;
    const wf = b.peek(wfRec);
    const queue: { run: WfRun; contactId: string; templateId: string; stepId: string }[] = [];
    const contactCopy = (id: string) => { const r = this.ws.get(id) as Rec<Contact> | undefined; return r ? b.edit(r) : undefined; };
    const host: WfHost = {
      now: () => now,
      contact: (id) => { const r = this.ws.get(id) as Rec<Contact> | undefined; if (!r || r.deleted) return undefined; const d = b.peek(r); const co = this.companyOf(d); return { id, email: d.email, stage: d.stage, tags: d.tags, custom: d.custom ?? {}, first: d.first, last: d.last, company: co?.name, title: d.title, suppressed: isSuppressed(this.suppression() ? b.peek(this.suppression()!) : undefined, d.email) }; },
      verify: (email) => verifyAddress(email, this.personas().map((p) => p.data)),
      suppressed: (email) => isSuppressed(this.suppression() ? b.peek(this.suppression()!) : undefined, email),
      responseSince: (id, since) => this.respSince(id, since, b),
      oooUntil: (id) => { const c = this.ws.get(id) as Rec<Contact> | undefined; return c ? this.personaFor(c.data.email)?.data.ooo_until ?? null : null; },
      setField: (id, field, value) => { const d = contactCopy(id); if (!d) return; if (field === 'stage') d.stage = value as Contact['stage']; else d.custom = { ...(d.custom ?? {}), [field.replace(/^custom\./, '')]: value }; this.retrigger(b, exec, id, field, now); },
      addTag: (id, tag) => { const d = contactCopy(id); if (d && tag && !d.tags.includes(tag)) d.tags = [...d.tags, tag]; },
      createTask: (id, title, days) => { const proj = this.ws.list<Project>('project')[0]; const c = this.ws.get(id)?.data as Contact | undefined; b.add<Task>('projects', 'task', { title: `${title}${c ? `: ${c.first} ${c.last}` : ''}`, project_id: proj?.id ?? null, status: 'todo', priority: 'high', assignee: ME.email, due: addDays(now.slice(0, 10), days), subtasks: [], depends_on: [], comments: [], contact_id: id, source_record: exec.workflow_id }); },
      createDeal: (id, stage) => { const c = this.ws.get(id)?.data as Contact | undefined; if (!c) return; const p = this.personaFor(c.email)?.data; b.add<Deal>('crm', 'deal', { name: `${this.companyOf(c)?.name ?? c.last} · ${SELLER.product}`, company_id: c.company_id ?? null, contact_id: id, value: p ? Math.max(3600, Math.round(p.employees / 25) * 300 * 12) : 3600, currency: 'USD', stage: stage as Deal['stage'], close_date: addDays(now.slice(0, 10), 45), pipeline: 'New business' }); },
      notify: (id, message) => { const c = this.ws.get(id)?.data as Contact | undefined; b.add<SimEmail>('mail', 'email', { folder: 'inbox', thread_id: `notify-${id}`, from: { name: 'JOVLIS Workflows', email: 'workflows@lumenstack.example' }, to: [ME.email], cc: [], subject: `Workflow notification: ${c ? `${c.first} ${c.last}` : 'contact'}`, body: textToHtml(`${message}\n\nContact: ${c ? `${c.first} ${c.last} <${c.email}>` : id}\nWorkflow: ${wf.name}`), at: now, read: false, starred: false, labels: ['Notification'], attachments: [], simulated: true, sim: { system: 'workflow' } }); },
      queueSend: (run, contactId, templateId, stepId) => queue.push({ run, contactId, templateId, stepId }),
      webhook: (url, cred) => sandboxWebhook(url, cred, (ref) => resolveCredential(this.ws.list<VaultCredential>('credential').map((r) => r.data), ref, 'crm.webhooks:write', this.now())),
    };
    const before = exec.errors.length;
    tick(wf, exec, host);
    if (exec.errors.length > before) {
      const err = exec.errors[exec.errors.length - 1];
      if (/execution limit/i.test(err) || /re-?trigger|loop/i.test(err)) this.coach(b, `loop:${exec.workflow_id}`, 'critical', 'crm', `Your automation has executed repeatedly because its trigger updates the same record that initiated the workflow. Review the trigger conditions. (${err})`, exec.workflow_id);
      else this.coach(b, `wferr:${exec.workflow_id}:${err.slice(0, 20)}`, 'warn', 'crm', `Workflow "${wf.name}" failed for some contacts: ${err} Open the execution log to debug, fix the step, and re-run.`, exec.workflow_id);
    }
    if (queue.length) this.sendQueued(b, exec, queue, now);
  }

  /** A field-updated trigger that is changed by its own workflow re-enrols the contact: a loop, stopped by the limit. */
  private retrigger(b: Batch, exec: WfExec, contactId: string, field: string, now: string) {
    for (const w of this.ws.list<Workflow>('workflow')) {
      const d = b.peek(w); if (d.status !== 'active' || d.trigger.type !== 'field_updated' || (d.trigger.field ?? '').replace(/^custom\./, '') !== field.replace(/^custom\./, '')) continue;
      const target = w.id === exec.workflow_id ? exec : undefined; if (!target) continue;
      const n = target.runs.filter((r) => r.contact_id === contactId).length;
      if (n >= WF_LIMITS.reentriesPerContact) { if (!target.errors.some((e) => e.includes(contactId))) target.errors.push(`Loop detected: contact ${contactId} re-triggered the workflow ${n} times (the trigger watches "${field}", which the workflow itself updates). Further runs blocked.`); continue; }
      const c = this.ws.get(contactId) as Rec<Contact> | undefined; if (c) target.runs.push(newRun(contactId, c.data.email, now));
    }
  }

  /** Activate a workflow with its own trigger (not through a campaign). */
  async activateWorkflow(workflowId: string): Promise<{ ok: boolean; message: string }> {
    return this.serial(async () => {
      const w = this.ws.get(workflowId) as Rec<Workflow> | undefined; if (!w) return { ok: false, message: 'Workflow not found.' };
      const now = this.now(); const b = new Batch(this.ws);
      b.edit(w).status = 'active';
      const t = w.data.trigger;
      const contacts = this.ws.list<Contact>('contact').filter((c) => t.type === 'contact_created' ? true : t.type === 'tag_added' ? c.data.tags.includes(t.value ?? '') : t.type === 'field_updated' ? testRule({ id: c.id, email: c.data.email, stage: c.data.stage, tags: c.data.tags, custom: c.data.custom ?? {}, first: c.data.first, last: c.data.last }, t.field ?? '', 'not_empty') : false);
      const execId = b.add<WfExec>('crm', 'wf_exec', { workflow_id: w.id, campaign_id: null, started_at: now, status: 'running', runs: contacts.slice(0, 200).map((c) => newRun(c.id, c.data.email, now)), errors: [], trigger_fires: contacts.length });
      b.log({ app: 'crm', type: 'crm.workflow_activated', record_id: w.id, summary: `Workflow "${w.data.name}" activated for ${contacts.length} contacts` });
      this.tickExec(b, execId, now);
      const ok = await this.flush(b);
      return { ok, message: ok ? `Activated for ${contacts.length} contacts.` : this.ws.error?.message ?? 'Failed.' };
    });
  }

  private sendQueued(b: Batch, exec: WfExec, queue: { run: WfRun; contactId: string; templateId: string; stepId: string }[], now: string) {
    let camp = exec.campaign_id ? (this.ws.get(exec.campaign_id) as Rec<Campaign> | undefined) : undefined;
    let campData: Campaign;
    if (camp) campData = b.edit(camp);
    else {
      const existing = this.ws.list<Campaign>('campaign').find((c) => c.data.notes === 'workflow');
      if (existing) { camp = existing; campData = b.edit(existing); } else { const id = b.add<Campaign>('crm', 'campaign', { name: 'Workflow emails', segment_id: null, workflow_id: exec.workflow_id, template_id: null, mailbox_id: this.mailbox()?.id ?? null, daily_limit: this.mailbox()?.data.daily_limit ?? 40, status: 'running', launched_at: now, deliveries: [], diagnostics: [], notes: 'workflow' }); campData = b.newOf<Campaign>('campaign').find((x) => x.id === id)!.data; exec.campaign_id = id; }
    }
    const campId = exec.campaign_id!;
    const domRec = this.domain(); const mbRec = this.mailbox();
    if (!domRec || !mbRec) { for (const q of queue) q.run.log.push({ at: now, step: q.stepId, type: 'error', message: 'No sending domain or mailbox is configured.', level: 'error' }); return; }
    const dom = b.edit(domRec); const mb = b.edit(mbRec);
    const supp = this.suppression() ? b.peek(this.suppression()!) : undefined;
    const byTemplate = new Map<string, typeof queue>(); for (const q of queue) byTemplate.set(q.templateId, [...(byTemplate.get(q.templateId) ?? []), q]);
    const seed = this.currentRun()?.data.seed ?? 'seed';
    const seenPersona = new Set<string>(campData.deliveries.filter((d) => d.at === now).map((d) => this.personaFor(d.email)?.id ?? d.email));
    for (const [tid, items] of byTemplate) {
      const tRec = this.ws.get(tid) as Rec<EmailTemplate> | undefined;
      if (!tRec) { for (const q of items) { q.run.status = 'failed'; q.run.log.push({ at: now, step: q.stepId, type: 'error', message: 'The template was deleted.', level: 'error' }); } continue; }
      const tpl = tRec.data;
      const lint = lintTemplate(tpl);
      const variantOf = (cid: string) => tpl.variants[tpl.ab_split && tpl.variants.length > 1 ? hash32(cid) % tpl.variants.length : 0];
      const rendered = new Map<string, ReturnType<typeof render>>();
      const recips: Recipient[] = [];
      for (const q of items) {
        const c = this.ws.get(q.contactId) as Rec<Contact> | undefined; if (!c) continue;
        const cd = b.peek(c); const per = this.personaFor(cd.email);
        const rd = render(variantOf(c.id), this.renderCtx({ ...c, data: cd }));
        rendered.set(c.id, rd);
        const pd = per ? b.peek(per) : null;
        const v = (cd.custom?.['Email status'] ?? '') as Recipient['verified'];
        recips.push({ contact_id: c.id, email: cd.email, persona: pd, verified: v || null, suppressed: isSuppressed(supp, cd.email), icp: pd?.icp_fit ?? 0.3, priorMarketing: pd?.state.sends ?? 0, lastMarketingAt: pd?.state.last_sent_at ?? null });
      }
      const sample = [...rendered.values()];
      const personalised = sample.length ? sample.filter((x) => !x.missing.length).length / sample.length > 0.8 && tpl.variants.some((v) => /\{\{\s*(first_name|company|custom\.)/.test(v.body)) : false;
      const relevance = sample.length ? recips.reduce((s, r) => s + (r.persona ? relevanceTo(rendered.get(r.contact_id)!.body, r.persona.needs) : 0), 0) / Math.max(1, recips.filter((r) => r.persona).length) : 0;
      const result = evaluateBatch({ seed, now, step: items[0].stepId, campaignId: campId, domain: dom, mailbox: mb, recipients: recips, marketing: tpl.purpose !== 'reply',
        content: { highIssues: lint.filter((i) => i.severity === 'high').length, mediumIssues: lint.filter((i) => i.severity === 'medium').length, personalised, relevance, hasUnsubscribe: tpl.variants.every((v) => /unsubscribe|opt.?out/i.test(v.body)), variantOf: (cid) => variantOf(cid).key } });
      // apply outcomes
      mb.sent_by_day = { ...mb.sent_by_day, [dayOf(now)]: result.sentToday };
      campData.deliveries = [...campData.deliveries, ...result.deliveries.map((d) => ({ ...d, ...(recips.find((r) => r.contact_id === d.contact_id)?.suppressed ? { violation: 'suppressed' } : {}) }))].slice(-3000) as Delivery[];
      campData.diagnostics = result.factors;
      this.adjustReputation(b, result.reputationDelta, result.summary, now, result.mailboxDelta);
      for (const d of result.deliveries) {
        const q = items.find((x) => x.contactId === d.contact_id)!;
        if (d.outcome === 'throttled') {
          // held back: try again tomorrow morning at the same step
          const lp = partsIn(now, 'Africa/Lagos'); q.run.status = 'waiting'; q.run.wait_until = zoned(addDays(lp.date, 1), '09:00', 'Africa/Lagos');
          q.run.path = [...q.run.path]; q.run.path[q.run.path.length - 1] -= 1; // re-run the send step after the wait
          q.run.log.push({ at: now, step: q.stepId, type: 'send_email', message: 'Held back by the mailbox daily limit; will retry tomorrow.', level: 'warn' });
          continue;
        }
        if (d.outcome === 'blocked_restricted' || d.outcome === 'blocked_invalid') { q.run.status = 'failed'; q.run.log.push({ at: now, step: q.stepId, type: 'error', message: d.outcome === 'blocked_restricted' ? 'Not sent: the domain is restricted.' : 'Not sent: the address is not a valid email.', level: 'error' }); continue; }
        if (d.outcome === 'blocked_suppressed') { q.run.log.push({ at: now, step: q.stepId, type: 'send_email', message: 'Skipped: the address is on the suppression list.', level: 'warn' }); continue; }
        q.run.log.push({ at: now, step: q.stepId, type: 'send_email', message: `Delivered: ${d.outcome.replace('_', ' ')}.`, level: d.outcome === 'inbox' ? 'info' : 'warn' });
        const per = this.personaFor(d.email); if (!per) continue;
        const pd = b.edit(per); const rd = rendered.get(d.contact_id)!;
        const dup = seenPersona.has(per.id); seenPersona.add(per.id);
        const afterOptOut = pd.do_not_contact || ['unsubscribed', 'complained'].includes(pd.state.status) || isSuppressed(supp, d.email);
        pd.state.sends += 1; pd.state.last_sent_at = now; pd.state.status = (pd.state.status as string) === 'new' ? 'contacted' : pd.state.status;
        const thread = pd.state.thread_id ?? `conv-${pd.lead_id}`; pd.state.thread_id = thread;
        let emailId: string | undefined;
        if (d.outcome === 'inbox' || d.outcome === 'spam') emailId = b.add<SimEmail>('mail', 'email', { folder: 'sent', thread_id: thread, from: { name: ME.name, email: mbRec.data.address }, to: [d.email], cc: [], subject: rd.subject, body: textToHtml(rd.body), at: now, read: true, starred: false, labels: ['Campaign'], attachments: [], simulated: true, sim: { persona_id: per.id, campaign_id: campId } });
        const turn: ConvTurn = { at: now, dir: 'out', email_id: emailId, campaign_id: campId, marketing: true }; pd.state.history = [...pd.state.history, turn].slice(-40);
        if (d.outcome === 'bounce_hard') { pd.state.status = pd.state.status === 'new' || pd.state.status === 'contacted' ? 'bounced' : pd.state.status; b.add<SimEmail>('mail', 'email', { folder: 'inbox', thread_id: `bounce-${d.contact_id}`, from: { name: 'Mail Delivery Subsystem', email: 'mailer-daemon@jovlismail.example' }, to: [mbRec.data.address], cc: [], subject: `Undeliverable: ${rd.subject}`, body: textToHtml(`Delivery to ${d.email} failed permanently.\n\n550 5.1.1 The email account that you tried to reach does not exist.`), at: now, read: false, starred: false, labels: ['Bounce'], attachments: [], simulated: true, sim: { system: 'bounce' } }); continue; }
        if (d.outcome === 'bounce_soft') continue;
        const reply = respondToOutreach(pd, { seed, now, placement: d.outcome, relevance: relevanceTo(rd.body, pd.needs), personalised: !rd.missing.length && /\{\{\s*first_name/.test(variantOf(d.contact_id).body), sends: pd.state.sends, afterOptOut, hasUnsubscribe: /unsubscribe|opt.?out/i.test(rd.body), followUp: pd.state.sends > 1, duplicateSend: dup });
        if (reply.intent === 'no_response') continue;
        const due = reply.intent === 'out_of_office' ? iso(new Date(now).getTime() + 0.05 * H) : this.businessTime(pd, new Date(now).getTime() + reply.delayHours * H, `${per.id}:${pd.state.sends}`);
        this.schedule(b, due, 'persona_reply', { persona_id: per.id, intent: reply.intent, text: reply.text, question: reply.question, campaign_id: campId, from: d.email, meta: reply.meta ?? null }, `${pd.first} ${pd.last} answers`);
      }
      if (result.restrict && !dom.restricted) this.restrict(b, dom, campData, result.restrict, now);
      b.log({ app: 'crm', type: 'sim.campaign_sent', record_id: campId, summary: result.summary, payload: { step: items[0].stepId, reputation: dom.reputation } });
    }
  }

  private restrict(b: Batch, dom: SendingDomain, camp: Campaign, reason: string, now: string) {
    dom.restricted = true; dom.restricted_reason = reason; dom.restricted_at = now; camp.status = 'restricted'; camp.restricted_reason = reason; camp.notes = camp.notes || 'problem'; // the recovery exercise works on this campaign
    b.add<SimEmail>('mail', 'email', { folder: 'inbox', thread_id: `relay-${now}`, from: { name: 'JOVLIS Mail Relay', email: 'compliance@jovlismail.example' }, to: [ME.email], cc: [SELLER.manager.email], subject: `Sending restricted for ${dom.domain}`, body: textToHtml(`${reason}\n\nWhat happens now: no further email will be sent from ${dom.domain} until the causes are fixed and a review passes. Open CRM > Deliverability for the diagnostics.\n\n(Simulated, educational model: real providers use their own rules.)`), at: now, read: false, starred: true, labels: ['Deliverability'], attachments: [], simulated: true, sim: { system: 'relay' } });
    this.coach(b, `restrict:${dom.domain}`, 'critical', 'crm', `${reason} A recovery exercise has been assigned: pause, diagnose, fix, then recover gradually.`);
    const run = this.currentRun(); if (run && !b.peek(run).recovery) b.edit(run).recovery = { assigned_at: now, reason };
    b.log({ app: 'crm', type: 'sim.domain_restricted', summary: `Domain ${dom.domain} restricted`, payload: { reason } });
  }

  private adjustReputation(b: Batch, delta: number, reason: string, now: string, mailboxDelta = delta) {
    const dr = this.domain(); if (!dr || !delta) return;
    const d = b.edit(dr); d.reputation = Math.max(0, Math.min(100, d.reputation + delta)); d.history = [...d.history, { at: now, score: d.reputation, reason }].slice(-120);
    const mr = this.mailbox(); if (mr) { const m = b.edit(mr); m.reputation = Math.max(0, Math.min(100, m.reputation + mailboxDelta)); }
  }

  private reputationTick(b: Batch, now: string) {
    const dr = this.domain(); if (!dr) return;
    const d = b.edit(dr);
    const y = dayOf(new Date(new Date(now).getTime() - 24 * H).toISOString());
    const all = this.ws.list<Campaign>('campaign').flatMap((c) => b.peek(c).deliveries);
    const sent = all.filter((x) => dayOf(x.at) === y && !['throttled', 'blocked_restricted', 'blocked_invalid', 'blocked_suppressed'].includes(x.outcome));
    const complaints = this.personas().flatMap((p) => p.data.state.history).filter((h) => h.dir === 'in' && h.intent === 'complaint' && dayOf(h.at) === y).length;
    const a = authStatus(d); const mb = this.mailbox();
    const ch = dailyReputationChange(d, { sentYesterday: sent.length, bouncesYesterday: sent.filter((x) => x.outcome === 'bounce_hard').length, complaintsYesterday: complaints, authOk: a.spf === 'pass' && a.dkim === 'pass' && a.dmarc === 'pass', withinLimits: !mb || sent.length <= warmupLimit(mailboxAgeDays(mb.data, now)) });
    if (ch.delta) { d.reputation = Math.max(0, Math.min(100, d.reputation + ch.delta)); d.history = [...d.history, { at: now, score: d.reputation, reason: ch.reason }].slice(-120); if (mb) b.edit(mb).reputation = Math.max(0, Math.min(100, b.peek(mb).reputation + ch.delta)); }
    this.schedule(b, iso(new Date(now).getTime() + 24 * H), 'reputation_tick', {}, 'Daily reputation update');
  }

  private businessEvent(b: Batch, kind: string, now: string) {
    if (kind === 'priority_change') {
      b.add<SimEmail>('mail', 'email', { folder: 'inbox', thread_id: `prio-${now}`, from: { name: 'Folake Adebayo', email: SELLER.manager.email }, to: [ME.email], cc: [], subject: 'Change of priorities: Kenya first', body: textToHtml('Quick change: our Nairobi partner can take demos next week, so please prioritise replies and meetings with Kenyan prospects. Nothing else changes, and do not chase anyone who said no.\n\nFolake'), at: now, read: false, starred: false, labels: ['Manager'], attachments: [], simulated: true, sim: { system: 'event' } });
      b.log({ app: 'workplace', type: 'sim.business_event', summary: 'Manager changed priorities (Kenya first)' });
    }
  }

  // ------------------------------------------------------------------ CRM data quality actions
  async verifyContacts(ids?: string[]) {
    return this.serial(async () => {
      const b = new Batch(this.ws); const personas = this.personas().map((p) => p.data); let n = 0; const tally: Record<string, number> = {};
      for (const c of this.ws.list<Contact>('contact').filter((x) => !ids || ids.includes(x.id))) { const v = verifyAddress(c.data.email, personas); const d = b.edit(c); d.custom = { ...(d.custom ?? {}), 'Email status': v }; n++; tally[v] = (tally[v] ?? 0) + 1; }
      b.log({ app: 'crm', type: 'crm.emails_verified', summary: `Verified ${n} email addresses (${Object.entries(tally).map(([k, v]) => `${v} ${k}`).join(', ')})`, payload: tally });
      const ok = await this.flush(b); return { ok, tally };
    });
  }
  async bulkContacts(kind: 'tag_invalid' | 'phones' | 'names' | 'stage_lead') {
    return this.serial(async () => {
      const b = new Batch(this.ws); let n = 0;
      for (const c of this.ws.list<Contact>('contact')) {
        const d = c.data;
        if (kind === 'tag_invalid' && (d.custom?.['Email status'] === 'invalid') && !d.tags.includes('Invalid email')) { b.edit(c).tags = [...d.tags, 'Invalid email']; n++; }
        if (kind === 'phones' && d.phone) { const p = normalisePhone(d.phone, d.custom?.Country); if (p && p !== d.phone) { b.edit(c).phone = p; n++; } }
        if (kind === 'names') { const f = properCase(d.first); const l = properCase(d.last); if (f !== d.first || l !== d.last) { const e = b.edit(c); e.first = f; e.last = l; n++; } }
        if (kind === 'stage_lead' && d.stage === 'customer' && d.source === 'CSV import') { b.edit(c).stage = 'lead'; n++; }
      }
      const label = { tag_invalid: 'Tagged invalid emails', phones: 'Standardised phone numbers', names: 'Fixed name formatting', stage_lead: 'Changed imported Customer stages to Lead' }[kind];
      b.log({ app: 'crm', type: `crm.quality_${kind}`, summary: `${label} (${n} contacts)`, payload: { count: n } });
      const ok = n ? await this.flush(b) : true; return { ok, count: n };
    });
  }
  async suppress(entries: Omit<SuppressionEntry, 'at'>[]) {
    return this.serial(async () => {
      const b = new Batch(this.ws); const now = this.now();
      let rec = this.suppression();
      if (!rec) { b.add<Suppression>('crm', 'suppression', { entries: [] }); await this.flush(b); rec = this.suppression(); }
      const b2 = new Batch(this.ws); const d = b2.edit(rec!); const have = new Set(d.entries.map((e) => e.email.toLowerCase())); let n = 0;
      for (const e of entries) { const em = e.email.trim().toLowerCase(); if (!em || have.has(em)) continue; have.add(em); d.entries = [...d.entries, { ...e, email: em, at: now }]; n++; }
      b2.log({ app: 'crm', type: 'crm.suppressed', summary: `${n} address${n === 1 ? '' : 'es'} added to the suppression list`, payload: { count: n } });
      const ok = n ? await this.flush(b2) : true;
      if (ok && n) { this.serialFree(() => this.refreshReplyCrm()); }
      return { ok, added: n };
    });
  }
  async unsuppress(email: string) {
    return this.serial(async () => { const rec = this.suppression(); if (!rec) return false; const b = new Batch(this.ws); const d = b.edit(rec); d.entries = d.entries.filter((e) => e.email.toLowerCase() !== email.toLowerCase()); b.log({ app: 'crm', type: 'crm.unsuppressed', summary: `${email} removed from the suppression list` }); return this.flush(b); });
  }
  private serialFree(fn: () => Promise<unknown>) { setTimeout(() => void fn(), 0); }

  private async afterImport() {
    const contacts = this.ws.list<Contact>('contact');
    const dupEmails = contacts.length - new Set(contacts.map((c) => c.data.email.toLowerCase())).size;
    const { duplicateGroups } = await import('./quality');
    const groups = duplicateGroups(contacts);
    if (!groups.length) return;
    const b = new Batch(this.ws);
    this.coach(b, 'import:dups', 'warn', 'crm', `You imported ${contacts.length} records, but ${groups.reduce((s, g) => s + g.length - 1, 0)} look like duplicates of other contacts${dupEmails ? ` (${dupEmails} with the same email address)` : ''}. Review the duplicate management tool before launching your campaign.`);
    await this.flush(b);
  }

  // ------------------------------------------------------------------ deliverability actions
  async saveDns(records: SendingDomain['records']) {
    return this.serial(async () => { const d = this.domain(); if (!d) return false; const b = new Batch(this.ws); b.edit(d).records = records; const a = authStatus({ domain: d.data.domain, records }); b.log({ app: 'crm', type: 'crm.dns_updated', record_id: d.id, summary: `DNS records updated (SPF ${a.spf}, DKIM ${a.dkim}, DMARC ${a.dmarc})` }); return this.flush(b); });
  }
  async setMailboxLimit(limit: number) {
    return this.serial(async () => { const m = this.mailbox(); if (!m) return false; const b = new Batch(this.ws); b.edit(m).daily_limit = Math.max(0, Math.min(1000, Math.round(limit))); for (const c of this.ws.list<Campaign>('campaign')) if (c.data.mailbox_id === m.id || c.data.notes === 'problem') b.edit(c).daily_limit = b.peek(m).daily_limit; b.log({ app: 'crm', type: 'crm.mailbox_limit', summary: `Mailbox daily limit set to ${b.peek(m).daily_limit}` }); return this.flush(b); });
  }
  /** Lifts a restriction only when every cause is fixed and reputation has recovered enough. */
  async requestReview(): Promise<{ ok: boolean; problems: string[] }> {
    return this.serial(async () => {
      const d = this.domain(); if (!d) return { ok: false, problems: ['No domain.'] };
      const v = this.view(); const t = this.template('cr.deliverability_recovery')!;
      const needed = ['domain_authenticated', 'list_cleaned', 'targeting_improved', 'volume_reduced', 'content_fixed', 'dnc_suppressed', 'campaign_paused'];
      const steps = evaluateSteps({ ...t, steps: t.steps.filter((s) => needed.includes(s.check.type)) }, v);
      const problems = steps.filter((s) => !s.passed).map((s) => `${s.label}: ${s.detail}`);
      if (d.data.reputation < 55) problems.push(`Reputation is ${d.data.reputation}/100; it must recover to at least 55. Keep sending paused and let simulated days pass.`);
      const b = new Batch(this.ws);
      if (!problems.length) { const dd = b.edit(d); dd.restricted = false; dd.restricted_reason = null; b.log({ app: 'crm', type: 'crm.restriction_review_passed', summary: `Review passed: sending allowed again for ${d.data.domain}`, payload: { virtual_at: this.now() } }); for (const c of this.ws.list<Campaign>('campaign').filter((x) => x.data.status === 'restricted')) b.edit(c).status = 'paused'; }
      else b.log({ app: 'crm', type: 'crm.restriction_review_failed', summary: `Review failed: ${problems.length} problem${problems.length > 1 ? 's' : ''} remain`, payload: { problems } });
      await this.flush(b);
      return { ok: !problems.length, problems };
    });
  }

  // ------------------------------------------------------------------ assessment and coaching
  private coach(b: Batch, key: string, severity: Coaching['severity'], app: string, message: string, recordId?: string | null) {
    const exists = this.ws.list<Coaching>('coaching').some((c) => c.data.key === key && !c.data.resolved) || b.newOf<Coaching>('coaching').some((c) => c.data.key === key);
    if (exists) return;
    b.add<Coaching>('workplace', 'coaching', { at: this.now(), key, severity, app, message, deferred: this.mode() === 'assessment', resolved: false, record_id: recordId ?? null });
  }
  async markScoresViewed() { if (!this.ws.activity.some((a) => a.type === 'sim.scores_viewed' && a.at >= (this.currentRun()?.data.started_real ?? this.currentRun()?.data.started_at ?? '0'))) await this.ws.log([{ app: 'workplace', type: 'sim.scores_viewed', summary: 'Reviewed assessment scores' }]); }
  async submit(run = this.currentRun()) {
    if (!run) return null;
    await this.refreshReplyCrm();
    const res = this.assess(run)!;
    // save the result first: an assessment workspace is locked by the submission
    const saved = await this.serial(async () => {
      const b = new Batch(this.ws); const d = b.edit(run); d.assessment = res; d.completed_at = this.now(); d.submitted = run.data.mode === 'assessment';
      for (const c of this.coaching().filter((x) => x.data.deferred)) b.edit(c).deferred = false;
      b.log({ app: 'workplace', type: 'sim.assessed', summary: `Scenario assessed: ${res.score}/100${res.remediation ? ' (remediation required)' : ''}`, payload: { score: res.score, passed: res.passed, remediation: res.remediation } });
      return this.flush(b);
    });
    if (!saved) return { error: this.ws.error?.message ?? 'Could not save the result.' };
    // Formal attempts (Assessment mode or an assessment workspace) are graded on the server from the saved
    // records; the browser's score is never stored as the result. Offline there is no server, so the result
    // is recorded as a browser-calculated practice result and labelled that way.
    const formal = run.data.mode === 'assessment' || this.ws.workspace.type === 'assessment';
    const grade = this.ws.backend.grade;
    if (formal && grade) {
      const g = await grade.call(this.ws.backend, this.ws.workspace.id, run.id, res.score);
      if (!g.ok) return { error: g.error.message };
      if (g.locked) await this.ws.load();
      return { result: { ...res, score: g.score, passed: g.passed, remediation: g.remediation }, locked: !!g.locked, gradedBy: 'server' as const, integrityOk: g.integrity_ok, clientScore: res.score };
    }
    const r = await this.ws.backend.submit(this.ws.workspace.id, run.data.scenario_key, run.data.mode, res.score, res.passed, res.remediation, { categories: res.categories.map((c) => ({ key: c.key, score: c.score, weight: c.weight })), violations: res.violations, seed: run.data.seed });
    if (!r.ok) return { error: r.error.message };
    if (r.locked) await this.ws.load();
    return { result: res, locked: !!r.locked, gradedBy: 'client' as const };
  }
  async resolveCoaching(id: string) { const c = this.ws.get(id) as Rec<Coaching> | undefined; if (!c) return; await this.ws.save([this.ws.patch(c, { resolved: true })]); }

  // ------------------------------------------------------------------ helpers
  private async flush(b: Batch) {
    const ch = b.changes();
    if (!ch.length && !b.activity.length) return true;
    return this.ws.saveMany(ch, b.activity.slice(0, 50));
  }
}

export { SELLER, NEEDS, cap };
