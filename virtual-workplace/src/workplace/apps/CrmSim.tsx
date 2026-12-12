/**
 * CRM outreach tools driven by the simulation engine: data quality, segments, template studio,
 * workflows with execution logs, campaigns (launch, performance, diagnostics), conversations with
 * reply feedback, and deliverability (DNS, mailbox, reputation, suppression). Everything is simulated:
 * no email leaves the Lab and no real DNS is read or changed.
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Megaphone, MessageSquare, Pause, Play, Plus, Rocket, ShieldCheck, Trash2, Wand2, Workflow as WfIcon, Filter, FileText, Gauge, XCircle } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useSim, useWorkplace } from '../context';
import type { VaultCredential } from '../../safety/vault';
import { Empty, Field, Input, Modal, Pill, SaveState, Select, TextArea, Toolbar, cx, parseCsv } from '../kit';
import { ME, htmlToText, type Contact, type DriveFile, type Email } from '../model';
import { sendEmail } from '../actions';
import type { Rec } from '../store';
import { qualityReport } from '../../sim/quality';
import { segmentMembers } from '../../sim/scenarios';
import { lintForRecipients, lintTemplate, render } from '../../sim/template';
import { describeStep, exampleWorkflow, GROUP_LABEL, GROUPS, lintWorkflow } from '../../sim/workflow';
import { authStatus, mailboxAgeDays, MODEL_NOTE, requiredRecords, warmupLimit } from '../../sim/deliverability';
import { consentOptOuts, mergeAll, suppressFromCsv, suppressOptOuts } from '../../sim/ops';
import type { Campaign, DnsRecord, EmailTemplate, Persona, ReplyEval, RuleOp, Segment, SegmentRule, StepType, TemplateVariant, WfExec, WfStep, Workflow } from '../../sim/types';
import { fmtSim } from '../../sim/ui/Scenarios';
import { campaignMetrics, pctOf, variantMetrics } from '../../sim/metrics';

const Scroll = ({ children }: { children: React.ReactNode }) => <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">{children}</div>;
const Head = ({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) => (
  <Toolbar><h2 className="font-display text-[16px] font-semibold">{title}</h2>{sub && <span className="hidden text-[12.5px] text-text-2 md:inline">{sub}</span>}<span className="flex-1" />{children}<SaveState /></Toolbar>
);
const Box = ({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) => (
  <section className={cx('mb-4 rounded-lg border border-line bg-surface p-4 text-[13.5px]', className)}>{title && <h3 className="mb-2 text-[14px] font-semibold">{title}</h3>}{children}</section>
);
const Sev = ({ s }: { s: 'high' | 'medium' | 'low' | 'bad' | 'warn' | 'ok' }) => s === 'ok' ? <CheckCircle2 size={14} aria-label="OK" className="mt-0.5 shrink-0 text-success" /> : <AlertTriangle size={14} aria-label={s === 'high' || s === 'bad' ? 'Serious' : 'Warning'} className={cx('mt-0.5 shrink-0', s === 'high' || s === 'bad' ? 'text-danger-text' : 'text-[var(--gold)]')} />;
/** email HTML as text that keeps its paragraphs and line breaks */
const plain = (html: string) => html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n\n').split('\n').map((l) => htmlToText(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();

// ------------------------------------------------------------------ data quality
export function DataQualityView({ onDuplicates }: { onDuplicates: () => void }) {
  const engine = useSim(); const ws = engine.ws;
  const contacts = ws.list<Contact>('contact');
  const q = qualityReport(contacts, (e) => engine.isSuppressed(e));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (label: string, fn: () => Promise<unknown>) => { setBusy(true); const r = await fn(); setBusy(false); setMsg(`${label}: ${typeof r === 'object' && r && 'count' in r ? `${(r as { count: number }).count} contacts changed` : typeof r === 'object' && r && 'tally' in r ? Object.entries((r as { tally: Record<string, number> }).tally).map(([k, v]) => `${v} ${k}`).join(', ') : typeof r === 'object' && r && 'added' in r ? `${(r as { added: number }).added} added` : typeof r === 'object' && r && 'groups' in r ? `${(r as { groups: number }).groups} groups merged` : 'done'}.`); };
  const actions: Record<string, [string, () => Promise<unknown>] | null> = {
    duplicates: null,
    unverified: ['Verify emails', () => engine.verifyContacts()],
    invalid_kept: ['Tag invalid emails', () => engine.bulkContacts('tag_invalid')],
    phone: ['Standardise phones', () => engine.bulkContacts('phones')],
    names: ['Fix name formatting', () => engine.bulkContacts('names')],
    customers: ['Change imported Customers to Lead', () => engine.bulkContacts('stage_lead')],
    dnc: ['Add opted-out contacts to suppression', () => suppressOptOuts(engine)],
    missing_title: null,
  };
  if (!contacts.length) return <><Head title="Data quality" /><Empty icon={Filter} title="No contacts yet" body="Import a lead list first (Contacts > Import)." /></>;
  return (
    <>
      <Head title="Data quality" sub="Fix the list before anyone is emailed: every problem here costs replies or reputation later." />
      <Scroll>
        <Box>
          <div className="flex items-end gap-4"><div><div className="font-display text-[34px] font-semibold leading-none">{q.score}</div><div className="text-[12px] text-text-2">list health out of 100</div></div><div className="text-[13px] text-text-2">{q.total} contacts · {q.duplicates} likely duplicates · {q.unverified} unverified · {q.phoneNotE164} phones not in +country format · {q.customers} marked Customer</div></div>
        </Box>
        {msg && <p role="status" className="mb-3 text-[13px]">{msg}</p>}
        {q.issues.length === 0 ? <Box><p className="flex items-center gap-2"><CheckCircle2 size={16} className="text-success" aria-hidden />No problems found.</p></Box> : q.issues.map((i) => (
          <Box key={i.key}>
            <div className="flex flex-wrap items-start gap-3">
              <Sev s={['duplicates', 'invalid_kept', 'dnc'].includes(i.key) ? 'high' : 'medium'} />
              <div className="min-w-0 flex-1"><div className="font-semibold">{i.label}: {i.count}</div><div className="text-text-2">{i.fix}</div></div>
              {i.key === 'duplicates' ? <span className="flex gap-2"><Button size="sm" onClick={onDuplicates}>Review duplicates</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => void run('Merged', () => mergeAll(ws))}>Merge all (suggested record kept)</Button></span>
                : actions[i.key] ? <Button size="sm" disabled={busy || ws.workspace.locked} onClick={() => void run(actions[i.key]![0], actions[i.key]![1])}>{actions[i.key]![0]}</Button> : null}
            </div>
          </Box>
        ))}
        <p className="text-[12px] text-text-2">Email verification is simulated: it reports what a verification service would (valid, invalid, risky role addresses). No address is contacted.</p>
      </Scroll>
    </>
  );
}

// ------------------------------------------------------------------ segments
const BASE_FIELDS = [['stage', 'Lifecycle stage'], ['tags', 'Tags'], ['title', 'Job title'], ['company', 'Company'], ['email', 'Email'], ['suppressed', 'On suppression list (yes/no)']] as const;
const OPS: [RuleOp, string][] = [['equals', 'is'], ['not_equals', 'is not'], ['contains', 'contains (use ; for any of)'], ['in', 'is one of (separate with ;)'], ['not_in', 'is none of'], ['gte', '≥'], ['lte', '≤'], ['is_empty', 'is empty'], ['not_empty', 'is not empty'], ['has_tag', 'has tag'], ['not_tag', 'does not have tag']];

export function SegmentsView() {
  const engine = useSim(); const ws = engine.ws;
  const segs = ws.list<Segment>('segment');
  const [edit, setEdit] = useState<Rec<Segment> | 'new' | null>(null);
  return (
    <>
      <Head title="Segments" sub="Rule-based audiences: who should receive a campaign.">{!ws.workspace.locked && <Button size="sm" variant="primary" icon={Plus} onClick={() => setEdit('new')}>New segment</Button>}</Head>
      <Scroll>
        {!segs.length ? <Empty icon={Filter} title="No segments yet" body="Build an audience from your contacts' fields, tags and custom fields." /> : segs.map((s) => {
          const m = segmentMembers(engine.view(), s.data); const supp = m.filter((c) => engine.isSuppressed(c.data.email)).length; const inv = m.filter((c) => (c.data.custom?.['Email status'] ?? '') === 'invalid').length;
          return (
            <Box key={s.id}>
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1"><div className="font-semibold">{s.data.name}</div><div className="text-text-2">{s.data.rules.length ? s.data.rules.map((r) => `${r.field} ${OPS.find((o) => o[0] === r.op)?.[1].split(' (')[0]} ${r.value ?? ''}`).join(s.data.match === 'all' ? ' AND ' : ' OR ') : 'Everyone'}</div>
                  <div className="mt-1 flex flex-wrap gap-2 text-[12.5px]"><Pill className="border-line">{m.length} contacts</Pill>{supp > 0 && <Pill className="border-[var(--danger)] text-danger-text">{supp} suppressed</Pill>}{inv > 0 && <Pill className="border-[var(--danger)] text-danger-text">{inv} invalid emails</Pill>}</div></div>
                {!ws.workspace.locked && <Button size="sm" variant="ghost" onClick={() => setEdit(s)}>Edit</Button>}
              </div>
            </Box>
          );
        })}
      </Scroll>
      {edit && <SegmentModal rec={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function SegmentModal({ rec, onClose }: { rec?: Rec<Segment>; onClose: () => void }) {
  const engine = useSim(); const ws = engine.ws;
  const [d, setD] = useState<Segment>(rec?.data ?? { name: '', match: 'all', rules: [{ field: 'stage', op: 'equals', value: 'lead' }] });
  const customKeys = useMemo(() => [...new Set(ws.list<Contact>('contact').flatMap((c) => Object.keys(c.data.custom ?? {})))].sort(), [ws]);
  const members = segmentMembers(engine.view(), d);
  const setRule = (i: number, p: Partial<SegmentRule>) => setD((x) => ({ ...x, rules: x.rules.map((r, j) => (j === i ? { ...r, ...p } : r)) }));
  const save = async () => { const ok = await ws.save([rec ? ws.patch(rec, d) : ws.draft<Segment>('crm', 'segment', d)], [{ app: 'crm', type: rec ? 'crm.segment_updated' : 'crm.segment_created', summary: `Segment "${d.name}" saved (${members.length} contacts)` }]); if (ok) onClose(); };
  return (
    <Modal title={rec ? 'Edit segment' : 'New segment'} wide onClose={onClose} footer={<>{rec && <Button variant="ghost" icon={Trash2} onClick={async () => { await ws.save([ws.remove(rec)]); onClose(); }}>Delete</Button>}<span className="flex-1" /><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!d.name.trim()} onClick={save}>Save segment</Button></>}>
      <div className="space-y-3 text-[13.5px]">
        <div className="grid gap-3 sm:grid-cols-[1fr_200px]"><Field label="Name"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
          <Field label="Match"><Select value={d.match} onChange={(e) => setD({ ...d, match: e.target.value as 'all' | 'any' })}><option value="all">All rules (AND)</option><option value="any">Any rule (OR)</option></Select></Field></div>
        {d.rules.map((r, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Field label={i === 0 ? 'Field' : ''}><Select aria-label="Field" value={r.field} onChange={(e) => setRule(i, { field: e.target.value })}>{BASE_FIELDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}{customKeys.map((k) => <option key={k} value={`custom.${k}`}>{k} (custom field)</option>)}</Select></Field>
            <Field label={i === 0 ? 'Condition' : ''}><Select aria-label="Condition" value={r.op} onChange={(e) => setRule(i, { op: e.target.value as RuleOp })}>{OPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label={i === 0 ? 'Value' : ''}><Input aria-label="Value" value={r.value ?? ''} disabled={r.op === 'is_empty' || r.op === 'not_empty'} onChange={(e) => setRule(i, { value: e.target.value })} /></Field>
            <Button variant="ghost" icon={Trash2} aria-label="Remove rule" onClick={() => setD({ ...d, rules: d.rules.filter((_, j) => j !== i) })} />
          </div>
        ))}
        <Button size="sm" icon={Plus} onClick={() => setD({ ...d, rules: [...d.rules, { field: customKeys[0] ? `custom.${customKeys[0]}` : 'stage', op: 'equals', value: '' }] })}>Add rule</Button>
        <div className="rounded-lg bg-surface-2 p-3"><div className="font-semibold">{members.length} matching contacts</div><div className="mt-1 text-[12.5px] text-text-2">{members.slice(0, 12).map((c) => `${c.data.first} ${c.data.last} (${c.data.title || 'no title'})`).join(' · ')}{members.length > 12 ? ' …' : ''}</div></div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ template studio
const VARS = ['{{first_name|there}}', '{{last_name}}', '{{company|your team}}', '{{title}}', '{{industry}}', '{{country}}', '{{custom.Field name}}', '{{sender_name}}', '{{unsubscribe_link}}', '{{meeting_link}}', '{{#if industry = Logistics}}…{{else}}…{{/if}}'];
export function TemplatesView() {
  const engine = useSim(); const ws = engine.ws;
  const list = ws.list<EmailTemplate>('email_template');
  const [open, setOpen] = useState<string | 'new' | null>(null);
  if (open) return <TemplateEditor id={open === 'new' ? null : open} onBack={() => setOpen(null)} />;
  return (
    <>
      <Head title="Template studio" sub="Personalised email templates with A/B variants and checks.">{!ws.workspace.locked && <Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen('new')}>New template</Button>}</Head>
      <Scroll>
        {!list.length ? <Empty icon={FileText} title="No templates yet" body="Write a first email and a follow-up. Preview them for real contacts before you use them." /> : list.map((t) => {
          const issues = lintTemplate(t.data); const high = issues.filter((i) => i.severity === 'high').length;
          return <Box key={t.id}><div className="flex items-center gap-3"><div className="min-w-0 flex-1"><div className="font-semibold">{t.data.name}</div><div className="text-text-2">{t.data.purpose.replace('_', ' ')} · {t.data.variants.length} variant{t.data.variants.length > 1 ? 's' : ''}{t.data.ab_split ? ' · A/B test' : ''}</div></div>{high ? <Pill className="border-[var(--danger)] text-danger-text">{high} serious issue{high > 1 ? 's' : ''}</Pill> : <Pill className="border-line">Checks pass</Pill>}<Button size="sm" variant="ghost" onClick={() => setOpen(t.id)}>Open</Button></div></Box>;
        })}
      </Scroll>
    </>
  );
}

function TemplateEditor({ id, onBack }: { id: string | null; onBack: () => void }) {
  const engine = useSim(); const ws = engine.ws;
  const rec = id ? (ws.get(id) as Rec<EmailTemplate>) : undefined;
  const [d, setD] = useState<EmailTemplate>(rec?.data ?? { name: 'First outreach', purpose: 'outreach', format: 'plain', ab_split: false, variants: [{ key: 'A', subject: '', preview: '', body: 'Hi {{first_name|there}},\n\n\n\n{{sender_name}}\n\nUnsubscribe: {{unsubscribe_link}}' }] });
  const [vi, setVi] = useState(0);
  const segs = ws.list<Segment>('segment');
  const [segId, setSegId] = useState(segs[0]?.id ?? '');
  const seg = segs.find((s) => s.id === segId);
  const recips = (seg ? segmentMembers(engine.view(), seg.data) : ws.list<Contact>('contact')).slice(0, 200);
  const [ci, setCi] = useState(0);
  const contact = recips[Math.min(ci, recips.length - 1)];
  const v = d.variants[Math.min(vi, d.variants.length - 1)];
  const preview = contact ? render(v, engine.renderCtx(contact)) : null;
  const issues = [...lintTemplate(d), ...(recips.length ? lintForRecipients(d, recips.slice(0, 80).map((c) => ({ id: c.id, ctx: engine.renderCtx(c) }))) : [])];
  const setV = (p: Partial<TemplateVariant>) => setD((x) => ({ ...x, variants: x.variants.map((y, j) => (j === vi ? { ...y, ...p } : y)) }));
  const save = async () => { const ok = await ws.save([rec ? ws.patch(rec, d) : ws.draft<EmailTemplate>('crm', 'email_template', d)], [{ app: 'crm', type: 'crm.template_saved', summary: `Template "${d.name}" saved (${issues.filter((i) => i.severity === 'high').length} serious issues)` }]); if (ok) onBack(); };
  return (
    <>
      <Head title={rec ? d.name : 'New template'}><Button size="sm" variant="ghost" onClick={onBack}>Back</Button>{!ws.workspace.locked && <Button size="sm" variant="primary" onClick={save}>Save template</Button>}</Head>
      <Scroll>
        <div className="grid gap-4 xl:grid-cols-2">
          <div>
            <Box>
              <div className="grid gap-3 sm:grid-cols-2"><Field label="Name"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
                <Field label="Purpose"><Select value={d.purpose} onChange={(e) => setD({ ...d, purpose: e.target.value as EmailTemplate['purpose'] })}><option value="outreach">First outreach</option><option value="follow_up">Follow-up</option><option value="reply">Reply snippet</option></Select></Field></div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {d.variants.map((x, j) => <button key={x.key} onClick={() => setVi(j)} className={cx('rounded-md border px-2.5 py-1 text-[13px]', j === vi ? 'border-brand font-semibold' : 'border-line')}>Variant {x.key}</button>)}
                {d.variants.length < 3 && <Button size="sm" variant="ghost" icon={Plus} onClick={() => { setD({ ...d, ab_split: true, variants: [...d.variants, { ...v, key: String.fromCharCode(65 + d.variants.length) }] }); setVi(d.variants.length); }}>Add variant (A/B test)</Button>}
                {d.variants.length > 1 && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => { setD({ ...d, variants: d.variants.filter((_, j) => j !== vi), ab_split: d.variants.length - 1 > 1 }); setVi(0); }}>Remove this variant</Button>}
              </div>
              <div className="mt-3 space-y-3">
                <Field label="Subject"><Input value={v.subject} onChange={(e) => setV({ subject: e.target.value })} /></Field>
                <Field label="Preview text"><Input value={v.preview} onChange={(e) => setV({ preview: e.target.value })} /></Field>
                <Field label="Body (plain text)"><TextArea rows={12} value={v.body} onChange={(e) => setV({ body: e.target.value })} /></Field>
              </div>
              <p className="mt-2 text-[12px] text-text-2">Variables: {VARS.map((x) => <code key={x} className="mr-1 rounded bg-surface-2 px-1">{x}</code>)}</p>
            </Box>
            <Box title="Checks">
              {!issues.length ? <p className="flex items-center gap-2"><CheckCircle2 size={15} className="text-success" aria-hidden />No problems found.</p> : <ul className="space-y-1">{issues.slice(0, 20).map((i, k) => <li key={k} className="flex items-start gap-2"><Sev s={i.severity} /><span>{i.variant ? `[${i.variant}] ` : ''}{i.message}</span></li>)}</ul>}
            </Box>
          </div>
          <Box title="Preview for a real recipient">
            <div className="grid gap-2 sm:grid-cols-2"><Field label="Audience"><Select value={segId} onChange={(e) => { setSegId(e.target.value); setCi(0); }}><option value="">All contacts</option>{segs.map((s) => <option key={s.id} value={s.id}>{s.data.name}</option>)}</Select></Field>
              <Field label={`Recipient (${recips.length})`}><Select value={ci} onChange={(e) => setCi(Number(e.target.value))}>{recips.slice(0, 200).map((c, k) => <option key={c.id} value={k}>{c.data.first} {c.data.last} · {c.data.email}</option>)}</Select></Field></div>
            {preview ? <div className="mt-3 rounded-lg border border-line p-3"><div className="text-[12px] text-text-2">To: {contact!.data.email}</div><div className="font-semibold">{preview.subject || <em className="text-text-2">(no subject)</em>}</div><div className="text-[12px] text-text-2">{preview.preview}</div><pre className="mt-2 whitespace-pre-wrap font-sans text-[13.5px]">{preview.body}</pre>
              {(preview.missing.length > 0 || preview.unresolved.length > 0) && <p className="mt-2 text-[12.5px] text-danger-text">{preview.missing.length ? `No value for: ${preview.missing.join(', ')}. ` : ''}{preview.unresolved.length ? `Unresolved: ${preview.unresolved.join(', ')}` : ''}</p>}</div> : <p className="text-text-2">Import contacts to preview.</p>}
          </Box>
        </div>
      </Scroll>
    </>
  );
}

// ------------------------------------------------------------------ workflows
const STEP_TYPES: [StepType, string][] = [['check_email_valid', 'Check email is valid'], ['check_suppression', 'Check suppression list'], ['condition', 'Condition (stop if not met)'], ['send_email', 'Send email'], ['wait', 'Wait'], ['wait_for_reply', 'Wait for a reply'], ['branch_on_response', 'Branch on response'], ['update_field', 'Update field'], ['add_tag', 'Add tag'], ['create_task', 'Create task'], ['create_deal', 'Create opportunity'], ['notify', 'Notify me'], ['webhook', 'Webhook (sandbox)'], ['stop', 'Stop']];
let sid = 0; const newId = () => `s${Date.now().toString(36)}${(sid++).toString(36)}`;

export function WorkflowsView() {
  const engine = useSim(); const ws = engine.ws;
  const list = ws.list<Workflow>('workflow');
  const [open, setOpen] = useState<string | 'new' | null>(null);
  if (open) return <WorkflowEditor id={open === 'new' ? null : open} onBack={() => setOpen(null)} />;
  return (
    <>
      <Head title="Workflows" sub="Automations with triggers, conditions, waits and response branches.">{!ws.workspace.locked && <Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen('new')}>New workflow</Button>}</Head>
      <Scroll>
        {!list.length ? <Empty icon={WfIcon} title="No workflows yet" body="Build the sequence a campaign runs for each contact." /> : list.map((w) => {
          const high = lintWorkflow(w.data).filter((i) => i.severity === 'high').length;
          const execs = ws.list<WfExec>('wf_exec').filter((x) => x.data.workflow_id === w.id);
          return <Box key={w.id}><div className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><div className="font-semibold">{w.data.name}</div><div className="text-text-2">{w.data.status} · {w.data.steps.length} steps · {execs.reduce((s, x) => s + x.data.runs.length, 0)} runs{execs.some((x) => x.data.errors.length) ? ` · ${execs.reduce((s, x) => s + x.data.errors.length, 0)} errors` : ''}</div></div>{high ? <Pill className="border-[var(--danger)] text-danger-text">{high} serious issue{high > 1 ? 's' : ''}</Pill> : <Pill className="border-line">Checks pass</Pill>}<Button size="sm" variant="ghost" onClick={() => setOpen(w.id)}>Open</Button></div></Box>;
        })}
      </Scroll>
    </>
  );
}

function StepEditor({ s, onChange, onRemove, onMove, templates, depth }: { s: WfStep; onChange: (s: WfStep) => void; onRemove: () => void; onMove: (d: -1 | 1) => void; templates: Rec<EmailTemplate>[]; depth: number }) {
  const set = (p: Partial<WfStep>) => onChange({ ...s, ...p });
  return (
    <div className={cx('rounded-lg border border-line bg-surface p-3', depth > 0 && 'ml-4')}>
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Step type" className="w-auto" value={s.type} onChange={(e) => set({ type: e.target.value as StepType })}>{STEP_TYPES.filter(([t]) => depth === 0 || t !== 'branch_on_response').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        {s.type === 'send_email' && <Select aria-label="Template" className="w-auto" value={s.template_id ?? ''} onChange={(e) => set({ template_id: e.target.value || undefined })}><option value="">Choose template…</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.data.name}</option>)}</Select>}
        {(s.type === 'wait' || s.type === 'wait_for_reply') && <><Input aria-label="Days" type="number" min={0} className="w-20" value={s.days ?? 0} onChange={(e) => set({ days: Number(e.target.value) })} /><span>days</span>{s.type === 'wait' && <label className="flex items-center gap-1 text-[12.5px]"><input type="checkbox" checked={s.value === 'until_return'} onChange={(e) => set({ value: e.target.checked ? 'until_return' : undefined })} />until out-of-office ends</label>}</>}
        {(s.type === 'condition' || s.type === 'update_field') && <><Input aria-label="Field" className="w-40" placeholder="custom.Country" value={s.field ?? ''} onChange={(e) => set({ field: e.target.value })} />{s.type === 'condition' && <Select aria-label="Condition" className="w-auto" value={s.op ?? 'equals'} onChange={(e) => set({ op: e.target.value as RuleOp })}>{OPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}<Input aria-label="Value" className="w-36" value={s.value ?? ''} onChange={(e) => set({ value: e.target.value })} /></>}
        {s.type === 'add_tag' && <Input aria-label="Tag" className="w-40" value={s.tag ?? ''} onChange={(e) => set({ tag: e.target.value })} />}
        {s.type === 'create_task' && <><Input aria-label="Task title" className="w-52" value={s.title ?? ''} onChange={(e) => set({ title: e.target.value })} /><Input aria-label="Due in days" type="number" className="w-20" value={s.days ?? 1} onChange={(e) => set({ days: Number(e.target.value) })} /></>}
        {s.type === 'create_deal' && <Select aria-label="Deal stage" className="w-auto" value={s.deal_stage ?? 'qualify'} onChange={(e) => set({ deal_stage: e.target.value })}><option value="qualify">Qualify</option><option value="proposal">Proposal</option></Select>}
        {s.type === 'notify' && <Input aria-label="Message" className="w-64" value={s.message ?? ''} onChange={(e) => set({ message: e.target.value })} />}
        {s.type === 'webhook' && <><Input aria-label="URL" className="w-64" placeholder="https://hooks.lumenstack.example/crm" value={s.url ?? ''} onChange={(e) => set({ url: e.target.value })} /><VaultRefSelect value={s.credential} onChange={(credential) => set({ credential })} /></>}
        <span className="flex-1" />
        <button aria-label="Move up" onClick={() => onMove(-1)} className="rounded p-1 hover:bg-hover"><ArrowUp size={14} /></button><button aria-label="Move down" onClick={() => onMove(1)} className="rounded p-1 hover:bg-hover"><ArrowDown size={14} /></button><button aria-label="Remove step" onClick={onRemove} className="rounded p-1 hover:bg-hover"><Trash2 size={14} /></button>
      </div>
      {s.type === 'branch_on_response' && (
        <div className="mt-2 space-y-2">{GROUPS.map((g) => (
          <div key={g}><div className="text-[12.5px] font-semibold text-text-2">If: {GROUP_LABEL[g]}</div>
            <StepList steps={s.branches?.[g] ?? []} onChange={(steps) => set({ branches: { ...(s.branches ?? {}), [g]: steps } })} templates={templates} depth={depth + 1} /></div>
        ))}</div>
      )}
    </div>
  );
}
function StepList({ steps, onChange, templates, depth }: { steps: WfStep[]; onChange: (s: WfStep[]) => void; templates: Rec<EmailTemplate>[]; depth: number }) {
  return (
    <div className="space-y-2">
      {steps.map((s, i) => <StepEditor key={s.id} s={s} depth={depth} templates={templates} onChange={(n) => onChange(steps.map((x, j) => (j === i ? n : x)))} onRemove={() => onChange(steps.filter((_, j) => j !== i))} onMove={(d) => { const j = i + d; if (j < 0 || j >= steps.length) return; const c = [...steps]; [c[i], c[j]] = [c[j], c[i]]; onChange(c); }} />)}
      <Button size="sm" variant="ghost" icon={Plus} className={depth ? 'ml-4' : ''} onClick={() => onChange([...steps, { id: newId(), type: depth ? 'stop' : 'send_email' }])}>Add step</Button>
    </div>
  );
}

function WorkflowEditor({ id, onBack }: { id: string | null; onBack: () => void }) {
  const engine = useSim(); const ws = engine.ws;
  const rec = id ? (ws.get(id) as Rec<Workflow>) : undefined;
  const [d, setD] = useState<Workflow>(rec?.data ?? { name: 'Outreach sequence', status: 'draft', trigger: { type: 'campaign_enrolled' }, steps: [] });
  const templates = ws.list<EmailTemplate>('email_template');
  const issues = lintWorkflow(d);
  const execs = rec ? ws.list<WfExec>('wf_exec').filter((x) => x.data.workflow_id === rec.id) : [];
  const [msg, setMsg] = useState<string | null>(null);
  const guided = engine.mode() === 'guided';
  const save = async () => { const ok = await ws.save([rec ? ws.patch(rec, d) : ws.draft<Workflow>('crm', 'workflow', d)], [{ app: 'crm', type: 'crm.workflow_saved', summary: `Workflow "${d.name}" saved (${issues.filter((i) => i.severity === 'high').length} serious issues)` }]); if (ok) onBack(); };
  const tplNames = Object.fromEntries(templates.map((t) => [t.id, t.data.name]));
  return (
    <>
      <Head title={rec ? d.name : 'New workflow'}><Button size="sm" variant="ghost" onClick={onBack}>Back</Button>{!ws.workspace.locked && <Button size="sm" variant="primary" onClick={save}>Save workflow</Button>}</Head>
      <Scroll>
        <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
          <div>
            <Box>
              <div className="grid gap-3 sm:grid-cols-3"><Field label="Name"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
                <Field label="Trigger"><Select value={d.trigger.type} onChange={(e) => setD({ ...d, trigger: { ...d.trigger, type: e.target.value as Workflow['trigger']['type'] } })}><option value="campaign_enrolled">Enrolled by a campaign</option><option value="contact_created">Contact created</option><option value="tag_added">Tag added</option><option value="field_updated">Field updated</option></Select></Field>
                {(d.trigger.type === 'tag_added' || d.trigger.type === 'field_updated') && <Field label={d.trigger.type === 'tag_added' ? 'Tag' : 'Field'}><Input value={(d.trigger.type === 'tag_added' ? d.trigger.value : d.trigger.field) ?? ''} onChange={(e) => setD({ ...d, trigger: d.trigger.type === 'tag_added' ? { ...d.trigger, value: e.target.value } : { ...d.trigger, field: e.target.value } })} /></Field>}</div>
              {guided && !d.steps.length && <Button size="sm" className="mt-3" icon={Wand2} onClick={() => setD({ ...exampleWorkflow(templates.find((t) => t.data.purpose === 'outreach')?.id, templates.find((t) => t.data.purpose === 'follow_up')?.id), name: d.name })}>Start from the recommended structure (guided mode)</Button>}
            </Box>
            <StepList steps={d.steps} onChange={(steps) => setD({ ...d, steps })} templates={templates} depth={0} />
          </div>
          <div>
            <Box title="Checks">{!issues.length ? <p className="flex items-center gap-2"><CheckCircle2 size={15} className="text-success" aria-hidden />No problems found.</p> : <ul className="space-y-1">{issues.map((i, k) => <li key={k} className="flex items-start gap-2"><Sev s={i.severity} /><span>{i.message}</span></li>)}</ul>}</Box>
            <Box title="Outline"><ol className="list-decimal space-y-0.5 pl-5 text-text-2">{d.steps.map((s) => <li key={s.id}>{describeStep(s, tplNames)}</li>)}</ol></Box>
            {rec && d.trigger.type !== 'campaign_enrolled' && !ws.workspace.locked && <Box title="Run"><Button size="sm" icon={Play} onClick={async () => { await save(); const r = await engine.activateWorkflow(rec.id); setMsg(r.message); }}>Activate for matching contacts</Button>{msg && <p className="mt-2" role="status">{msg}</p>}</Box>}
            {execs.length > 0 && <ExecLog execs={execs} />}
          </div>
        </div>
      </Scroll>
    </>
  );
}

function ExecLog({ execs }: { execs: Rec<WfExec>[] }) {
  const ws = useWorkplace();
  const runs = execs.flatMap((x) => x.data.runs.map((r) => ({ r, x })));
  const [filter, setFilter] = useState<'all' | 'failed' | 'waiting' | 'completed'>('all');
  const shown = runs.filter(({ r }) => filter === 'all' || r.status === filter || (filter === 'failed' && r.status === 'stopped')).slice(0, 60);
  const errors = execs.flatMap((x) => x.data.errors);
  return (
    <Box title="Execution log">
      {errors.length > 0 && <ul className="mb-2 space-y-1">{errors.slice(-5).map((e, i) => <li key={i} className="flex items-start gap-2 text-danger-text"><XCircle size={14} className="mt-0.5 shrink-0" aria-hidden />{e}</li>)}</ul>}
      <div className="mb-2 flex gap-1">{(['all', 'waiting', 'completed', 'failed'] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={cx('rounded px-2 py-0.5 text-[12px]', filter === f ? 'bg-hover font-semibold' : 'text-text-2')}>{f}</button>)}</div>
      <ul className="max-h-[420px] space-y-2 overflow-y-auto">{shown.map(({ r }, i) => {
        const c = ws.get(r.contact_id)?.data as Contact | undefined;
        return <li key={i} className="rounded border border-line p-2 text-[12.5px]"><div className="font-medium">{c ? `${c.first} ${c.last}` : r.email} <span className="text-text-2">· {r.status}{r.branch ? ` · ${r.branch}` : ''}{r.wait_until ? ` · until ${fmtSim(r.wait_until)}` : ''}</span></div>
          <ul className="mt-1 text-text-2">{r.log.slice(-4).map((l, k) => <li key={k} className={l.level === 'error' ? 'text-danger-text' : ''}>{fmtSim(l.at)}: {l.message}</li>)}</ul></li>;
      })}</ul>
    </Box>
  );
}

// ------------------------------------------------------------------ campaigns
export function CampaignsView() {
  const engine = useSim(); const ws = engine.ws;
  const list = ws.list<Campaign>('campaign');
  const [open, setOpen] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  if (open && ws.get(open)) return <CampaignDetail id={open} onBack={() => setOpen(null)} />;
  return (
    <>
      <Head title="Campaigns" sub="Simulated sending: no real email is sent.">{!ws.workspace.locked && <Button size="sm" variant="primary" icon={Plus} onClick={() => setCreate(true)}>New campaign</Button>}</Head>
      <Scroll>
        {!list.length ? <Empty icon={Megaphone} title="No campaigns yet" body="A campaign sends a workflow to a segment from your mailbox, within a daily limit." /> : list.map((c) => (
          <Box key={c.id}><div className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><div className="font-semibold">{c.data.name}</div><div className="text-text-2">{c.data.status}{c.data.launched_at ? ` · launched ${fmtSim(c.data.launched_at)}` : ''} · {campaignMetrics(c.data.deliveries).emailsSent} emails sent · daily limit {c.data.daily_limit}</div></div>
            {c.data.status === 'restricted' && <Pill className="border-[var(--danger)] text-danger-text">Restricted</Pill>}<Button size="sm" variant="ghost" onClick={() => setOpen(c.id)}>Open</Button></div></Box>
        ))}
      </Scroll>
      {create && <CampaignModal onClose={() => setCreate(false)} />}
    </>
  );
}

function CampaignModal({ onClose }: { onClose: () => void }) {
  const engine = useSim(); const ws = engine.ws;
  const segs = ws.list<Segment>('segment'); const wfs = ws.list<Workflow>('workflow'); const tpls = ws.list<EmailTemplate>('email_template');
  const mb = engine.mailbox();
  const [d, setD] = useState<Campaign>({ name: '', segment_id: segs[0]?.id ?? null, workflow_id: wfs[0]?.id ?? null, template_id: tpls[0]?.id ?? null, mailbox_id: mb?.id ?? null, daily_limit: mb?.data.daily_limit ?? 20, status: 'draft', launched_at: null, deliveries: [], diagnostics: [] });
  const rec = mb ? warmupLimit(mailboxAgeDays(mb.data, engine.now())) : 20;
  return (
    <Modal title="New campaign" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!d.name.trim() || !d.segment_id || !d.workflow_id} onClick={async () => { if (await ws.save([ws.draft<Campaign>('crm', 'campaign', d)], [{ app: 'crm', type: 'crm.campaign_created', summary: `Campaign "${d.name}" created` }])) onClose(); }}>Create</Button></>}>
      <div className="space-y-3 text-[13.5px]">
        <Field label="Name"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
        <Field label="Segment"><Select value={d.segment_id ?? ''} onChange={(e) => setD({ ...d, segment_id: e.target.value })}>{segs.map((s) => <option key={s.id} value={s.id}>{s.data.name} ({segmentMembers(engine.view(), s.data).length})</option>)}</Select></Field>
        <Field label="Workflow"><Select value={d.workflow_id ?? ''} onChange={(e) => setD({ ...d, workflow_id: e.target.value })}>{wfs.map((w) => <option key={w.id} value={w.id}>{w.data.name}</option>)}</Select></Field>
        <Field label="Main template (for reporting)"><Select value={d.template_id ?? ''} onChange={(e) => setD({ ...d, template_id: e.target.value })}>{tpls.map((t) => <option key={t.id} value={t.id}>{t.data.name}</option>)}</Select></Field>
        <Field label="Daily sending limit" hint={mb ? `From ${mb.data.address}. Recommended for a ${mailboxAgeDays(mb.data, engine.now())}-day-old mailbox: ${rec} a day or fewer.` : 'No mailbox in this workspace.'}><Input type="number" min={1} max={1000} value={d.daily_limit} onChange={(e) => setD({ ...d, daily_limit: Number(e.target.value) })} /></Field>
      </div>
    </Modal>
  );
}

function CampaignDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const engine = useSim(); const ws = engine.ws;
  const c = ws.get(id) as Rec<Campaign>;
  const [tab, setTab] = useState<'performance' | 'diagnostics' | 'activity'>('performance');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { void ws.log([{ app: 'crm', type: tab === 'diagnostics' ? 'sim.diagnostics_viewed' : tab === 'performance' ? 'sim.report_viewed' : 'crm.campaign_viewed', record_id: id, summary: `Opened campaign ${tab}` }]); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = campaignMetrics(c.data.deliveries);
  const variants = variantMetrics(c.data.deliveries);
  const intents = m.responsesByType;
  const locked = ws.workspace.locked;
  return (
    <>
      <Head title={c.data.name} sub={`${c.data.status}${c.data.launched_at ? ` · launched ${fmtSim(c.data.launched_at)}` : ''}`}>
        <Button size="sm" variant="ghost" onClick={onBack}>Back</Button>
        {!locked && c.data.status === 'draft' && <Button size="sm" variant="go" icon={Rocket} onClick={async () => { const r = await engine.launch(id); setMsg(r.message); }}>Launch (simulated)</Button>}
        {!locked && c.data.status === 'running' && <Button size="sm" icon={Pause} onClick={() => void engine.setCampaignStatus(id, 'paused')}>Pause</Button>}
        {!locked && c.data.status === 'paused' && <Button size="sm" icon={Play} onClick={async () => { const ok = await engine.setCampaignStatus(id, 'running'); setMsg(ok ? 'Resumed.' : 'Cannot resume while the domain is restricted.'); }}>Resume</Button>}
      </Head>
      <Scroll>
        {msg && <p role="status" className="mb-3">{msg}</p>}
        {c.data.status === 'restricted' && <Box className="border-[var(--danger)]"><p className="flex items-start gap-2"><AlertTriangle size={16} className="mt-0.5 text-danger-text" aria-hidden /><span><strong>Sending restricted.</strong> {c.data.restricted_reason} Open the diagnostics, fix the causes, let reputation recover, then request a review in Deliverability.</span></p></Box>}
        <nav className="mb-3 flex gap-1 border-b border-line">{(['performance', 'diagnostics', 'activity'] as const).map((k) => <button key={k} onClick={() => setTab(k)} className={cx('-mb-px border-b-2 px-3 py-1.5 text-[13.5px] capitalize', tab === k ? 'border-brand font-semibold' : 'border-transparent text-text-2')}>{k}</button>)}</nav>
        {tab === 'performance' && (
          <>
            <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-6">{[['Emails sent', m.emailsSent], ['Inbox', m.inbox], ['Spam folder', m.spam], ['Bounced', m.bounced], ['Held (limit)', m.held], ['People who replied', m.contactsReplied]].map(([l, v]) => <div key={l as string} className="rounded-lg border border-line bg-surface p-3"><div className="font-display text-[22px] font-semibold">{v as number}</div><div className="text-[12px] text-text-2">{l as string}</div></div>)}</div>
            <Box title="Rates"><p>Inbox placement {pctOf(m.inboxPlacement)} of delivered · bounce rate {pctOf(m.bounceRate)} of emails sent ({m.hardBounced} hard, {m.softBounced} soft) · reply rate {pctOf(m.replyRate)} ({m.contactsReplied} of {m.contactsReached} people reached) · opt-outs {m.optOuts}{m.outOfOffice ? ` · ${m.outOfOffice} out-of-office` : ''}{m.blocked ? ` · ${m.blocked} blocked before sending` : ''}</p><p className="mt-1 text-[12px] text-text-2">Rates count people, not emails, so a second workflow email does not change the reply rate. Opens are not shown: in a real inbox they are unreliable, so this simulation measures replies.</p></Box>
            {variants.length > 1 && <Box title="A/B test"><table className="w-full text-left text-[13px]"><thead className="text-text-2"><tr><th>Variant</th><th>People reached</th><th>Replied</th><th>Positive</th><th>Reply rate</th></tr></thead><tbody>{variants.map((v) => <tr key={v.variant} className="border-t border-line"><td>{v.variant}</td><td>{v.reached}</td><td>{v.replied}</td><td>{v.positive}</td><td>{pctOf(v.replyRate)}</td></tr>)}</tbody></table><p className="mt-1 text-[12px] text-text-2">Small samples: treat a difference of a few replies as noise, not proof.</p></Box>}
            <Box title="Responses by type">{intents.length ? <ul className="grid gap-1 sm:grid-cols-2">{intents.map(([k, n]) => <li key={k}>{k.replace(/_/g, ' ')}: <strong>{n}</strong></li>)}</ul> : <p className="text-text-2">No replies yet. Advance the clock to let business time pass.</p>}</Box>
          </>
        )}
        {tab === 'diagnostics' && (
          <>
            <Box title="What affected delivery (latest send)">{c.data.diagnostics.length ? <ul className="space-y-2">{c.data.diagnostics.map((f) => <li key={f.key} className="flex items-start gap-2"><Sev s={f.severity} /><span><strong>{f.label}</strong>{f.impact ? ` (${f.impact})` : ''}: {f.detail}</span></li>)}</ul> : <p className="text-text-2">Nothing sent yet.</p>}</Box>
            <p className="text-[12px] text-text-2">{MODEL_NOTE}</p>
          </>
        )}
        {tab === 'activity' && <Box><ul className="max-h-[480px] space-y-1 overflow-y-auto text-[12.5px]">{[...c.data.deliveries].reverse().slice(0, 150).map((d, i) => <li key={i}>{fmtSim(d.at)} · {d.email} · {d.outcome.replace(/_/g, ' ')}{d.response ? ` · replied: ${d.response.replace(/_/g, ' ')}` : ''}</li>)}</ul></Box>}
      </Scroll>
    </>
  );
}

// ------------------------------------------------------------------ conversations
type SimEmail = Email & { sim?: { persona_id?: string; intent?: string } };
export function ConversationsView() {
  const engine = useSim(); const ws = engine.ws;
  const personas = engine.personas().filter((p) => p.data.state.history.some((h) => h.dir === 'in'));
  const sorted = personas.sort((a, b) => (b.data.state.history.at(-1)?.at ?? '').localeCompare(a.data.state.history.at(-1)?.at ?? ''));
  const [sel, setSel] = useState<string | null>(null);
  const p = sel ? (ws.get(sel) as Rec<Persona>) : sorted[0];
  return (
    <>
      <Head title="Conversations" sub="Every reply from a prospect. Answer each one yourself." />
      <div className="flex min-h-0 flex-1">
        <ul className="scroll-thin w-[300px] shrink-0 overflow-y-auto border-r border-line">
          {!sorted.length && <li className="p-4 text-[13px] text-text-2">No replies yet.</li>}
          {sorted.map((x) => { const waiting = !!x.data.state.awaiting_reply_since; return (
            <li key={x.id}><button onClick={() => setSel(x.id)} className={cx('w-full border-b border-line px-3 py-2 text-left text-[13px] hover:bg-hover', p?.id === x.id && 'bg-hover')}>
              <div className="flex items-center gap-1 font-medium">{waiting && <span className="size-2 rounded-full bg-brand" aria-label="Waiting for your reply" />}{x.data.first} {x.data.last}</div>
              <div className="truncate text-[12px] text-text-2">{x.data.company} · {(x.data.state.last_intent ?? '').replace(/_/g, ' ')}</div></button></li>); })}
        </ul>
        {p ? <Thread p={p} /> : <Empty icon={MessageSquare} title="No conversations" body="Replies to your campaign appear here." />}
      </div>
    </>
  );
}

function Thread({ p }: { p: Rec<Persona> }) {
  const engine = useSim(); const ws = engine.ws;
  const ids = new Set(p.data.state.history.map((h) => h.email_id).filter(Boolean));
  const emails = ws.list<SimEmail>('email').filter((e) => ids.has(e.id) || e.data.sim?.persona_id === p.id || [...e.data.to, e.data.from.email].some((a) => a.toLowerCase() === p.data.true_email.toLowerCase())).sort((a, b) => a.data.at.localeCompare(b.data.at));
  const evals = ws.list<ReplyEval>('reply_eval').filter((e) => e.data.persona_id === p.id);
  const last = [...emails].reverse().find((e) => e.data.folder === 'inbox');
  const [body, setBody] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [showModel, setShowModel] = useState(false);
  const mode = engine.mode();
  const contact = ws.list<Contact>('contact').find((c) => c.data.email.toLowerCase() === p.data.true_email.toLowerCase());
  const send = async () => {
    if (!last) return;
    const r = await sendEmail(ws, { to: [last.data.from.email], cc: [], subject: last.data.subject.startsWith('Re:') ? last.data.subject : `Re: ${last.data.subject}`, body: body.split(/\n{2,}/).map((x) => `<p>${x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join(''), thread_id: last.data.thread_id, in_reply_to: last.id, attachments: [] });
    if (r.ok) { setBody(''); setErr(null); } else setErr(r.error ?? 'Could not send.');
  };
  const latestEval = evals.sort((a, b) => b.data.at.localeCompare(a.data.at))[0];
  return (
    <div className="scroll-thin min-w-0 flex-1 overflow-y-auto p-4">
      <div className="mb-3 text-[13px] text-text-2">{p.data.first} {p.data.last} · {p.data.title || 'title unknown'} · {p.data.company} · {p.data.country} ({p.data.tz.split('/')[1].replace('_', ' ')} time){contact ? '' : ' · not in your CRM'}</div>
      <div className="space-y-3">{emails.map((e) => (
        <article key={e.id} className={cx('rounded-lg border p-3 text-[13.5px]', e.data.folder === 'inbox' ? 'border-line bg-surface' : 'border-[color-mix(in_srgb,var(--brand)_35%,transparent)] bg-[color-mix(in_srgb,var(--brand)_5%,transparent)]')}>
          <div className="text-[12px] text-text-2">{e.data.folder === 'inbox' ? e.data.from.name : 'You'} · {fmtSim(e.data.at)}{e.data.sim?.intent ? ` · ${e.data.sim.intent.replace(/_/g, ' ')}` : ''}</div>
          <div className="font-medium">{e.data.subject}</div><p className="mt-1 whitespace-pre-line">{plain(e.data.body)}</p>
          {evals.filter((x) => x.data.email_id === e.id).map((x) => <ReplyFeedback key={x.id} ev={x} showExample={mode === 'guided'} />)}
        </article>
      ))}</div>
      {!ws.workspace.locked && last && (
        <div className="mt-4 rounded-lg border border-line bg-surface p-3">
          <Field label={`Reply to ${p.data.first}`}><TextArea rows={7} value={body} onChange={(e) => setBody(e.target.value)} placeholder={`Hi ${p.data.first},`} /></Field>
          {err && <p role="alert" className="mt-1 text-danger-text">{err}</p>}
          <div className="mt-2 flex flex-wrap gap-2"><Button variant="primary" disabled={!body.trim()} onClick={() => void send()}>Send reply (simulated)</Button>
            {mode === 'guided' && latestEval && <Button variant="ghost" onClick={() => setShowModel((v) => !v)}>{showModel ? 'Hide' : 'Show'} a model approach</Button>}</div>
          {showModel && latestEval && <pre className="mt-2 whitespace-pre-wrap rounded bg-surface-2 p-2 font-sans text-[13px]">{latestEval.data.example}</pre>}
          <p className="mt-2 text-[12px] text-text-2">Your reply is scored with a transparent rubric (no AI key needed) and {p.data.first} answers on their own schedule in their time zone. From: {ME.email}</p>
        </div>
      )}
    </div>
  );
}

function ReplyFeedback({ ev, showExample }: { ev: Rec<ReplyEval>; showExample: boolean }) {
  const [open, setOpen] = useState(false);
  const e = ev.data;
  return (
    <div className="mt-2 rounded-md bg-surface-2 p-2 text-[12.5px]">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left"><Gauge size={14} aria-hidden /><strong>Reply score {e.score}/100</strong><span className="text-text-2">· {e.criteria.filter((c) => c.score === c.max).length}/{e.criteria.length} criteria full marks · {open ? 'hide' : 'show'} feedback</span></button>
      {open && <div className="mt-2 space-y-2">
        <table className="w-full"><tbody>{e.criteria.map((c) => <tr key={c.key} className="border-t border-line align-top"><td className="py-0.5 pr-2 font-medium">{c.label}</td><td className="pr-2">{c.score}/{c.max}</td><td className="text-text-2">{c.feedback}</td></tr>)}</tbody></table>
        {e.strengths.length > 0 && <p><strong>Strengths:</strong> {e.strengths.join(' ')}</p>}
        {e.mistakes.length > 0 && <p><strong>Mistakes:</strong> {e.mistakes.join(' ')}</p>}
        {e.consequences.length > 0 && <p><strong>Likely consequence:</strong> {e.consequences.join(' ')}</p>}
        {e.improvements.length > 0 && <p><strong>Improve:</strong> {e.improvements.join(' ')}</p>}
        {showExample && <details><summary className="cursor-pointer">Model approach</summary><pre className="mt-1 whitespace-pre-wrap font-sans">{e.example}</pre></details>}
      </div>}
    </div>
  );
}

// ------------------------------------------------------------------ deliverability
export function DeliverabilityView() {
  const engine = useSim(); const ws = engine.ws;
  const dom = engine.domain(); const mb = engine.mailbox(); const supp = engine.suppression();
  const [records, setRecords] = useState<DnsRecord[]>(dom?.data.records ?? []);
  useEffect(() => { setRecords(dom?.data.records ?? []); }, [dom?.id, dom?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [limit, setLimit] = useState(mb?.data.daily_limit ?? 20);
  const [review, setReview] = useState<{ ok: boolean; problems: string[] } | null>(null);
  const [add, setAdd] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  if (!dom || !mb) return <><Head title="Deliverability" /><Empty icon={ShieldCheck} title="No sending domain in this workspace" body="Start an outreach scenario to get a (fictional) sending domain and mailbox." /></>;
  const a = authStatus({ domain: dom.data.domain, records });
  const req = requiredRecords(dom.data.domain);
  const age = mailboxAgeDays(mb.data, engine.now()); const warm = warmupLimit(age);
  const locked = ws.workspace.locked;
  const csvFiles = ws.list<DriveFile>('file').filter((f) => /\.csv$/i.test(f.data.name) && /email/i.test(parseCsv(f.data.content ?? '')[0]?.join(',') ?? ''));
  const optOuts = consentOptOuts(ws).filter((c) => !engine.isSuppressed(c.data.email)).length;
  return (
    <>
      <Head title="Deliverability" sub={`${dom.data.domain} · fictional domain, simulated DNS`} />
      <Scroll>
        {dom.data.restricted && <Box className="border-[var(--danger)]"><p className="flex items-start gap-2"><AlertTriangle size={16} className="mt-0.5 text-danger-text" aria-hidden /><span><strong>Sending restricted since {fmtSim(dom.data.restricted_at!)}.</strong> {dom.data.restricted_reason}</span></p>
          {!locked && <Button size="sm" className="mt-2" onClick={async () => setReview(await engine.requestReview())}>Request a review</Button>}
          {review && (review.ok ? <p className="mt-2 text-success" role="status">Review passed. Sending is allowed again: resume slowly.</p> : <ul className="mt-2 list-disc pl-5" role="status">{review.problems.map((p) => <li key={p}>{p}</li>)}</ul>)}</Box>}
        <div className="grid gap-4 xl:grid-cols-2">
          <Box title="Domain authentication (DNS records)">
            <div className="mb-2 flex gap-2 text-[12.5px]">{(['spf', 'dkim', 'dmarc'] as const).map((k) => <Pill key={k} className={a[k] === 'pass' ? 'border-line text-success' : 'border-[var(--danger)] text-danger-text'}>{k.toUpperCase()}: {a[k]}</Pill>)}</div>
            {a.problems.length > 0 && <ul className="mb-2 list-disc pl-5 text-[12.5px] text-text-2">{a.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            <p className="mb-1 text-[12.5px] font-semibold">Records your email provider (JOVLIS Mail Relay) asks you to publish</p>
            <table className="mb-3 w-full text-[12px]"><thead className="text-left text-text-2"><tr><th>Type</th><th>Host</th><th>Value</th></tr></thead><tbody>{req.map((r) => <tr key={r.key} className="border-t border-line align-top"><td>{r.type}</td><td>{r.host}</td><td className="break-all font-mono">{r.value}</td></tr>)}</tbody></table>
            <p className="mb-1 text-[12.5px] font-semibold">Your published records</p>
            {records.map((r, i) => (
              <div key={i} className="mb-1 grid gap-1 sm:grid-cols-[80px_140px_1fr_auto]">
                <Select aria-label="Type" value={r.type} disabled={locked} onChange={(e) => setRecords(records.map((x, j) => (j === i ? { ...x, type: e.target.value as DnsRecord['type'] } : x)))}><option>TXT</option><option>CNAME</option><option>MX</option></Select>
                <Input aria-label="Host" value={r.host} disabled={locked} onChange={(e) => setRecords(records.map((x, j) => (j === i ? { ...x, host: e.target.value } : x)))} />
                <Input aria-label="Value" value={r.value} disabled={locked} onChange={(e) => setRecords(records.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <Button variant="ghost" icon={Trash2} aria-label="Remove record" disabled={locked} onClick={() => setRecords(records.filter((_, j) => j !== i))} />
              </div>
            ))}
            {!locked && <div className="mt-2 flex gap-2"><Button size="sm" icon={Plus} onClick={() => setRecords([...records, { type: 'TXT', host: '@', value: '' }])}>Add record</Button><Button size="sm" variant="primary" onClick={async () => { await engine.saveDns(records); setMsg('DNS records saved (simulated; no real DNS is changed).'); }}>Save records</Button></div>}
          </Box>
          <div>
            <Box title="Mailbox and warm-up">
              <p>{mb.data.address} · {age} day{age === 1 ? '' : 's'} old · reputation {mb.data.reputation}/100</p>
              <p className="mt-1 text-text-2">A new mailbox builds trust gradually. Recommended maximum today: <strong>{warm}</strong> emails a day.</p>
              {!locked && <div className="mt-2 flex items-end gap-2"><Field label="Daily limit"><Input type="number" min={0} max={1000} value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="w-28" /></Field><Button size="sm" onClick={async () => { await engine.setMailboxLimit(limit); setMsg(`Daily limit set to ${limit}.`); }}>Save limit</Button></div>}
            </Box>
            <Box title={`Domain reputation: ${dom.data.reputation}/100`}>
              <Sparkline values={dom.data.history.map((h) => h.score)} />
              <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-[12px] text-text-2">{[...dom.data.history].reverse().slice(0, 20).map((h, i) => <li key={i}>{fmtSim(h.at)} · {h.score} · {h.reason}</li>)}</ul>
            </Box>
          </div>
        </div>
        {msg && <p role="status" className="mb-3">{msg}</p>}
        <Box title={`Suppression list (${supp?.data.entries.length ?? 0})`}>
          <p className="mb-2 text-text-2">Nobody on this list is emailed by any campaign or workflow. Add every unsubscribe, complaint and do-not-contact request.</p>
          {!locked && <div className="mb-3 flex flex-wrap items-end gap-2">
            <Field label="Add an address"><Input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="name@company.example" className="w-64" /></Field>
            <Button size="sm" disabled={!add.trim()} onClick={async () => { const r = await engine.suppress([{ email: add, reason: 'manual', source: 'Manual' }]); setAdd(''); setMsg(`${r.added} added.`); }}>Add</Button>
            {csvFiles.map((f) => <Button key={f.id} size="sm" variant="ghost" onClick={async () => { const r = await suppressFromCsv(engine, f.data.content ?? '', f.data.name); setMsg(`${r.added} addresses imported from ${f.data.name}.`); }}>Import {f.data.name}</Button>)}
            {optOuts > 0 && <Button size="sm" variant="ghost" onClick={async () => { const r = await suppressOptOuts(engine); setMsg(`${r.added} opted-out contacts added.`); }}>Add {optOuts} contacts whose Consent says they opted out</Button>}
          </div>}
          <ul className="max-h-56 overflow-y-auto text-[12.5px]">{(supp?.data.entries ?? []).slice().reverse().map((e) => <li key={e.email} className="flex items-center gap-2 border-t border-line py-1"><span className="flex-1">{e.email}</span><span className="text-text-2">{e.reason.replace('_', ' ')}{e.source ? ` · ${e.source}` : ''}</span>{!locked && <button className="text-text-2 hover:underline" onClick={() => void engine.unsuppress(e.email)}>Remove</button>}</li>)}</ul>
        </Box>
        <p className="text-[12px] text-text-2">{MODEL_NOTE}</p>
      </Scroll>
    </>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <p className="text-[12px] text-text-2">History appears as days pass.</p>;
  const w = 320; const h = 60; const step = w / (values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / 100) * h).toFixed(1)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} className="h-[60px] w-full" role="img" aria-label={`Reputation history from ${values[0]} to ${values[values.length - 1]}`}><line x1="0" x2={w} y1={h - 0.55 * h} y2={h - 0.55 * h} stroke="currentColor" strokeOpacity=".2" strokeDasharray="3 3" /><polyline points={pts} fill="none" stroke="var(--brand)" strokeWidth="2" /></svg>;
}


/** Workflow steps authenticate with a Credential Vault reference; a raw key cannot be typed here. */
function VaultRefSelect({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }) {
  const ws = useWorkplace();
  const refs = ws.list<VaultCredential>('credential');
  const legacy = value && !value.startsWith('vault://');
  return (
    <span className="inline-flex flex-col">
      <Select aria-label="Credential" className="w-60" value={legacy ? '' : value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">No credential</option>
        {refs.map((r) => <option key={r.id} value={r.data.ref} disabled={r.data.status !== 'active'}>{r.data.ref}{r.data.status !== 'active' ? ' (revoked)' : ''}</option>)}
      </Select>
      {legacy && <span className="text-[11.5px] text-warning">A plain-text key was removed: choose a vault reference.</span>}
      {!refs.length && <span className="text-[11.5px] text-text-2">Create a credential in the Credential Vault first.</span>}
    </span>
  );
}
