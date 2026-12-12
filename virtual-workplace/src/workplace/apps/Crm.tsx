/**
 * JOVLIS CRM: contacts, companies, custom fields, tags, notes, tasks, deals and pipeline, search, filters,
 * CSV import and export, duplicate management and activity history, all on the shared workplace store.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Building2, Contact as ContactIcon, Copy, Download, GitMerge, KanbanSquare, ListTodo, Mail, Plus, StickyNote, Tag, Trash2, Upload, UserPlus, Users, X, Calendar as CalIcon, History } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useWorkplace } from '../context';
import { AppFrame, Avatar, Empty, ErrorBar, Field, IconBtn, Input, Modal, Pill, RailItem, RailLabel, SaveState, Search, Select, TextArea, Toolbar, download, parseCsv, toCsv, cx } from '../kit';
import { addDays, fmtDate, fmtWhen, ME, todayIn, TEAM, WORK_TZ, type CalEvent, type Company, type Contact, type Deal, type DealStage, type Email, type Lifecycle, type Note, type Project, type Task } from '../model';
import { contactName } from '../actions';
import { openApp, useFocus } from '../nav';
import type { Change, Rec, WorkplaceStore } from '../store';

export const LIFECYCLE: { key: Lifecycle; label: string; colour: string }[] = [
  { key: 'lead', label: 'Lead', colour: '#0EA5E9' }, { key: 'prospect', label: 'Prospect', colour: '#7C3AED' }, { key: 'customer', label: 'Customer', colour: '#16A34A' }, { key: 'former_customer', label: 'Former customer', colour: '#64748B' },
];
export const DEAL_STAGES: { key: DealStage; label: string; colour: string; p: number }[] = [
  { key: 'qualify', label: 'Qualify', colour: '#0EA5E9', p: 0.1 }, { key: 'proposal', label: 'Proposal', colour: '#7C3AED', p: 0.4 }, { key: 'negotiation', label: 'Negotiation', colour: '#F59E0B', p: 0.7 }, { key: 'won', label: 'Won', colour: '#16A34A', p: 1 }, { key: 'lost', label: 'Lost', colour: '#94A3B8', p: 0 },
];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const money = (n: number, c = 'USD') => new Intl.NumberFormat('en-GB', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(n);
type Section = 'contacts' | 'companies' | 'deals' | 'duplicates';

/** Groups of contacts that look like the same person: same email, or same first initial + last name at the same company. */
export function duplicateGroups(contacts: Rec<Contact>[]): Rec<Contact>[][] {
  const parent = new Map<string, string>();
  const find = (x: string): string => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
  contacts.forEach((c) => parent.set(c.id, c.id));
  const union = (a: string, b: string) => parent.set(find(a), find(b));
  const by = new Map<string, string>();
  for (const c of contacts) {
    const keys = [`e:${c.data.email.toLowerCase().trim()}`, `n:${c.data.first.trim()[0]?.toLowerCase()}|${c.data.last.trim().toLowerCase()}|${c.data.company_id ?? ''}`];
    for (const k of keys) { if (k.endsWith('|') && !c.data.company_id) continue; const o = by.get(k); if (o) union(o, c.id); else by.set(k, c.id); }
  }
  const groups = new Map<string, Rec<Contact>[]>();
  for (const c of contacts) groups.set(find(c.id), [...(groups.get(find(c.id)) ?? []), c]);
  return [...groups.values()].filter((g) => g.length > 1);
}

/** Merge contacts into the primary: union tags and custom fields, keep stage of the primary, re-point notes, deals and tasks. */
export function mergeChanges(ws: WorkplaceStore, primary: Rec<Contact>, others: Rec<Contact>[]): Change[] {
  const data: Contact = { ...primary.data, tags: [...new Set([primary.data.tags, ...others.map((o) => o.data.tags)].flat())], custom: Object.assign({}, ...others.map((o) => o.data.custom).reverse(), primary.data.custom) };
  for (const o of others) { if (!data.phone && o.data.phone) data.phone = o.data.phone; if (!data.title && o.data.title) data.title = o.data.title; }
  const ids = new Set(others.map((o) => o.id));
  const changes: Change[] = [ws.patch(primary, data)];
  ws.list<Note>('note', (n) => ids.has(n.data.target_id)).forEach((n) => changes.push(ws.patch(n, { target_id: primary.id })));
  ws.list<Deal>('deal', (d) => !!d.data.contact_id && ids.has(d.data.contact_id)).forEach((d) => changes.push(ws.patch(d, { contact_id: primary.id })));
  ws.list<Task>('task', (t) => !!t.data.contact_id && ids.has(t.data.contact_id)).forEach((t) => changes.push(ws.patch(t, { contact_id: primary.id })));
  others.forEach((o) => changes.push(ws.remove(o)));
  return changes;
}

export function CrmApp() {
  const ws = useWorkplace();
  const focus = useFocus('crm');
  const [section, setSection] = useState<Section>('contacts');
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { if (!focus) return; const r = ws.get(focus); if (r?.kind === 'contact') { setSection('contacts'); setOpenId(r.id); } else if (r?.kind === 'company') { setSection('companies'); setOpenId(r.id); } else if (r?.kind === 'deal') setSection('deals'); }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const contacts = ws.list<Contact>('contact');
  const dups = duplicateGroups(contacts);
  const open = openId ? ws.get(openId) : undefined;
  return (
    <AppFrame label="JOVLIS CRM" rail={
      <div className="p-3">
        <RailLabel>Records</RailLabel>
        <div className="space-y-0.5">
          <RailItem icon={Users} label="Contacts" count={contacts.length} active={section === 'contacts'} onClick={() => { setSection('contacts'); setOpenId(null); }} />
          <RailItem icon={Building2} label="Companies" count={ws.list('company').length} active={section === 'companies'} onClick={() => { setSection('companies'); setOpenId(null); }} />
          <RailItem icon={KanbanSquare} label="Deals pipeline" count={ws.list<Deal>('deal', (d) => !['won', 'lost'].includes(d.data.stage)).length} active={section === 'deals'} onClick={() => { setSection('deals'); setOpenId(null); }} />
        </div>
        <RailLabel>Data quality</RailLabel>
        <RailItem icon={GitMerge} label="Duplicates" count={dups.length} active={section === 'duplicates'} onClick={() => { setSection('duplicates'); setOpenId(null); }} />
        <p className="mt-4 px-2.5 text-[11.5px] text-text-2">Practice CRM with fictional records. Changes are saved to your own workspace.</p>
      </div>
    }>
      <ErrorBar />
      {open?.kind === 'contact' ? <ContactDetail rec={open as Rec<Contact>} onBack={() => setOpenId(null)} onOpen={setOpenId} />
        : open?.kind === 'company' ? <CompanyDetail rec={open as Rec<Company>} onBack={() => setOpenId(null)} onOpen={setOpenId} />
        : section === 'contacts' ? <ContactsTable onOpen={setOpenId} />
        : section === 'companies' ? <CompaniesTable onOpen={setOpenId} />
        : section === 'deals' ? <Pipeline onOpen={setOpenId} />
        : <Duplicates groups={dups} onOpen={setOpenId} />}
    </AppFrame>
  );
}

function ContactsTable({ onOpen }: { onOpen: (id: string) => void }) {
  const ws = useWorkplace();
  const [q, setQ] = useState(''); const [stage, setStage] = useState(''); const [tag, setTag] = useState(''); const [owner, setOwner] = useState('');
  const [sort, setSort] = useState<{ k: 'name' | 'company' | 'stage' | 'updated'; dir: 1 | -1 }>({ k: 'updated', dir: -1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false); const [importing, setImporting] = useState(false); const [bulkTag, setBulkTag] = useState('');
  const contacts = ws.list<Contact>('contact');
  const companies = new Map(ws.list<Company>('company').map((c) => [c.id, c]));
  const tags = [...new Set(contacts.flatMap((c) => c.data.tags))].sort();
  const owners = [...new Set(contacts.map((c) => c.data.owner).filter(Boolean))] as string[];
  const ql = q.toLowerCase();
  const rows = contacts.filter((c) => (!ql || `${contactName(c.data)} ${c.data.email} ${c.data.title ?? ''} ${companies.get(c.data.company_id ?? '')?.data.name ?? ''} ${Object.values(c.data.custom).join(' ')}`.toLowerCase().includes(ql))
    && (!stage || c.data.stage === stage) && (!tag || c.data.tags.includes(tag)) && (!owner || c.data.owner === owner))
    .sort((a, b) => {
      const v = (c: Rec<Contact>) => sort.k === 'name' ? contactName(c.data) : sort.k === 'company' ? companies.get(c.data.company_id ?? '')?.data.name ?? '' : sort.k === 'stage' ? String(LIFECYCLE.findIndex((l) => l.key === c.data.stage)) : c.updated_at;
      return v(a).localeCompare(v(b)) * sort.dir;
    });
  const th = (k: typeof sort.k, label: string) => <th className="border-b border-line px-2 py-2 font-medium"><button onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : 1 }))} className="inline-flex items-center gap-1 hover:text-text" aria-label={`Sort by ${label}`}>{label}<ArrowDownUp size={11} aria-hidden className={sort.k === k ? 'text-text' : 'opacity-40'} /></button></th>;
  const sel = rows.filter((r) => selected.has(r.id));
  const exportCsv = () => {
    const list = sel.length ? sel : rows;
    download('jovlis-crm-contacts.csv', toCsv([['First name', 'Last name', 'Email', 'Phone', 'Job title', 'Company', 'Lifecycle stage', 'Tags', 'Owner'], ...list.map((c) => [c.data.first, c.data.last, c.data.email, c.data.phone, c.data.title, companies.get(c.data.company_id ?? '')?.data.name, c.data.stage, c.data.tags.join('; '), c.data.owner])]), 'text/csv');
    void ws.log([{ app: 'crm', type: 'crm.exported', summary: `Exported ${list.length} contacts to CSV` }]);
  };
  return (
    <>
      <Toolbar>
        <h2 className="font-display text-[16px] font-semibold">Contacts</h2>
        <span className="text-[12.5px] text-text-2">{rows.length} of {contacts.length}</span>
        <span className="flex-1" />
        <SaveState />
        <Button size="sm" icon={Upload} onClick={() => setImporting(true)}>Import</Button>
        <Button size="sm" icon={Download} onClick={exportCsv}>Export{sel.length ? ` (${sel.length})` : ''}</Button>
        <Button size="sm" variant="primary" icon={UserPlus} onClick={() => setCreating(true)}>New contact</Button>
      </Toolbar>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <Search value={q} onChange={setQ} placeholder="Search name, email, company, fields" className="w-64" />
        <Select aria-label="Filter by stage" className="h-8 w-auto" value={stage} onChange={(e) => setStage(e.target.value)}><option value="">All stages</option>{LIFECYCLE.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</Select>
        <Select aria-label="Filter by tag" className="h-8 w-auto" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">All tags</option>{tags.map((t) => <option key={t}>{t}</option>)}</Select>
        <Select aria-label="Filter by owner" className="h-8 w-auto" value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">All owners</option>{owners.map((t) => <option key={t}>{t}</option>)}</Select>
        {(q || stage || tag || owner) && <Button size="sm" variant="ghost" onClick={() => { setQ(''); setStage(''); setTag(''); setOwner(''); }}>Clear filters</Button>}
        {sel.length > 0 && <div className="ml-auto flex items-center gap-2 rounded-md bg-surface-2 px-2 py-1 text-[12.5px]">
          <span>{sel.length} selected</span>
          <form className="flex gap-1" onSubmit={async (e) => { e.preventDefault(); if (!bulkTag.trim()) return; await ws.save(sel.map((c) => ws.patch(c, { tags: [...new Set([...c.data.tags, bulkTag.trim()])] })), [{ app: 'crm', type: 'crm.bulk_tagged', summary: `Tagged ${sel.length} contacts "${bulkTag.trim()}"` }]); setBulkTag(''); }}>
            <Input aria-label="Tag to add" value={bulkTag} onChange={(e) => setBulkTag(e.target.value)} placeholder="Add tag" className="h-7 w-24" /><Button size="sm" type="submit" icon={Tag}>Tag</Button>
          </form>
          <Button size="sm" variant="ghost" icon={Trash2} onClick={async () => { await ws.save(sel.map((c) => ws.remove(c)), [{ app: 'crm', type: 'crm.bulk_deleted', summary: `Deleted ${sel.length} contacts` }]); setSelected(new Set()); }}>Delete</Button>
        </div>}
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        {rows.length === 0 ? <Empty icon={ContactIcon} title={contacts.length ? 'No contacts match these filters' : 'No contacts yet'} action={<Button icon={UserPlus} onClick={() => setCreating(true)}>New contact</Button>} /> : (
          <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 bg-surface"><tr className="text-left text-[12px] text-text-2">
              <th className="w-9 border-b border-line px-2"><input type="checkbox" aria-label="Select all" checked={sel.length === rows.length} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
              {th('name', 'Name')}<th className="border-b border-line px-2 py-2 font-medium">Email</th>{th('company', 'Company')}{th('stage', 'Stage')}<th className="border-b border-line px-2 py-2 font-medium">Tags</th><th className="border-b border-line px-2 py-2 font-medium">Owner</th>{th('updated', 'Updated')}
            </tr></thead>
            <tbody>{rows.map((c) => { const l = LIFECYCLE.find((x) => x.key === c.data.stage)!; const co = companies.get(c.data.company_id ?? ''); return (
              <tr key={c.id} className={cx('hover:bg-hover', selected.has(c.id) && 'bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]')}>
                <td className="border-b border-line px-2"><input type="checkbox" aria-label={`Select ${contactName(c.data)}`} checked={selected.has(c.id)} onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} /></td>
                <td className="border-b border-line px-2 py-2"><button onClick={() => onOpen(c.id)} className="flex items-center gap-2 font-medium hover:underline"><Avatar name={contactName(c.data)} email={c.data.email} size={24} />{contactName(c.data)}</button><div className="pl-8 text-[11.5px] text-text-2">{c.data.title}</div></td>
                <td className="border-b border-line px-2 py-2 text-text-2">{c.data.email}</td>
                <td className="border-b border-line px-2 py-2">{co ? <button onClick={() => onOpen(co.id)} className="hover:underline">{co.data.name}</button> : <span className="text-text-2">—</span>}</td>
                <td className="border-b border-line px-2 py-2"><Pill colour={l.colour}>{l.label}</Pill></td>
                <td className="border-b border-line px-2 py-2"><div className="flex flex-wrap gap-1">{c.data.tags.map((t) => <span key={t} className="rounded bg-surface-2 px-1.5 text-[11px]">{t}</span>)}</div></td>
                <td className="border-b border-line px-2 py-2 text-text-2">{c.data.owner}</td>
                <td className="border-b border-line px-2 py-2 text-text-2">{fmtWhen(c.updated_at)}</td>
              </tr>); })}</tbody>
          </table>
        )}
      </div>
      {creating && <ContactModal onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); onOpen(id); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
    </>
  );
}

export function ContactModal({ onClose, onSaved, rec, presetCompany }: { onClose: () => void; onSaved: (id: string) => void; rec?: Rec<Contact>; presetCompany?: string }) {
  const ws = useWorkplace();
  const companies = ws.list<Company>('company');
  const d = rec?.data;
  const [f, setF] = useState({ first: d?.first ?? '', last: d?.last ?? '', email: d?.email ?? '', phone: d?.phone ?? '', title: d?.title ?? '', company_id: d?.company_id ?? presetCompany ?? '', stage: d?.stage ?? 'lead' as Lifecycle, source: d?.source ?? '', owner: d?.owner ?? 'Amara Okafor' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const dupe = ws.list<Contact>('contact', (c) => c.id !== rec?.id && c.data.email.toLowerCase() === f.email.trim().toLowerCase())[0];
  const save = async () => {
    const e: Record<string, string> = {};
    if (!f.first.trim() && !f.last.trim()) e.first = 'Enter a first or last name.';
    if (!EMAIL_RE.test(f.email.trim())) e.email = 'Enter a valid email address.';
    else if (dupe) e.email = `${contactName(dupe.data)} already uses this email. Open that record or use another address.`;
    setErrors(e); if (Object.keys(e).length) return;
    const data: Contact = { ...(d ?? { tags: [], custom: {} }), first: f.first.trim(), last: f.last.trim(), email: f.email.trim(), phone: f.phone.trim(), title: f.title.trim(), company_id: f.company_id || null, stage: f.stage, source: f.source, owner: f.owner };
    const c = rec ? ws.patch(rec, data) : ws.draft('crm', 'contact', data);
    if (await ws.save([c], [{ app: 'crm', type: rec ? 'crm.contact_updated' : 'crm.contact_created', record_id: c.id, summary: `${rec ? 'Updated' : 'Created'} contact ${contactName(data)}`, payload: { stage: data.stage } }])) onSaved(c.id!);
  };
  return (
    <Modal title={rec ? 'Edit contact' : 'New contact'} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save contact</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name" error={errors.first}><Input value={f.first} onChange={(e) => set({ first: e.target.value })} /></Field>
        <Field label="Last name"><Input value={f.last} onChange={(e) => set({ last: e.target.value })} /></Field>
        <div className="col-span-2"><Field label="Email" error={errors.email}><Input type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} placeholder="name@company.example" /></Field></div>
        <Field label="Phone"><Input value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Job title"><Input value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Company"><Select value={f.company_id} onChange={(e) => set({ company_id: e.target.value })}><option value="">No company</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.data.name}</option>)}</Select></Field>
        <Field label="Lifecycle stage"><Select value={f.stage} onChange={(e) => set({ stage: e.target.value as Lifecycle })}>{LIFECYCLE.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</Select></Field>
        <Field label="Source"><Input value={f.source} onChange={(e) => set({ source: e.target.value })} placeholder="Referral, website…" /></Field>
        <Field label="Owner"><Select value={f.owner} onChange={(e) => set({ owner: e.target.value })}>{TEAM.map((p) => <option key={p.email}>{p.name}</option>)}</Select></Field>
      </div>
    </Modal>
  );
}

function ContactDetail({ rec, onBack, onOpen }: { rec: Rec<Contact>; onBack: () => void; onOpen: (id: string) => void }) {
  const ws = useWorkplace();
  const c = rec.data;
  const [edit, setEdit] = useState(false);
  const [note, setNote] = useState('');
  const [tag, setTag] = useState('');
  const [fieldKey, setFieldKey] = useState(''); const [fieldVal, setFieldVal] = useState('');
  const [taskTitle, setTaskTitle] = useState(''); const [taskDue, setTaskDue] = useState(addDays(todayIn(WORK_TZ), 2));
  const company = c.company_id ? (ws.get(c.company_id) as Rec<Company> | undefined) : undefined;
  const notes = ws.list<Note>('note', (n) => n.data.target_id === rec.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const tasks = ws.list<Task>('task', (t) => t.data.contact_id === rec.id);
  const deals = ws.list<Deal>('deal', (d) => d.data.contact_id === rec.id);
  const emails = ws.list<Email>('email', (e) => [e.data.from.email, ...e.data.to, ...e.data.cc].some((x) => x.toLowerCase() === c.email.toLowerCase()));
  const events = ws.list<CalEvent>('event', (e) => e.data.attendees.some((x) => x.toLowerCase() === c.email.toLowerCase()));
  const save = (p: Partial<Contact>, summary: string, type = 'crm.contact_updated') => ws.save([ws.patch(rec, p)], [{ app: 'crm', type, record_id: rec.id, summary }]);
  const timeline = useMemo(() => [
    ...notes.map((n) => ({ at: n.created_at, icon: StickyNote, text: n.data.body, who: n.data.author, open: undefined as (() => void) | undefined })),
    ...emails.map((e) => ({ at: e.data.at, icon: Mail, text: `${e.data.folder === 'sent' ? 'Email sent' : 'Email received'}: ${e.data.subject}`, who: e.data.from.name, open: () => openApp('mail', e.id) })),
    ...events.map((e) => ({ at: e.data.start, icon: CalIcon, text: `Meeting: ${e.data.title}`, who: '', open: () => openApp('calendar', e.id) })),
    ...tasks.map((t) => ({ at: t.created_at, icon: ListTodo, text: `Task: ${t.data.title} (${t.data.status.replace('_', ' ')})`, who: '', open: () => openApp('projects', t.id) })),
    ...ws.activity.filter((a) => a.record_id === rec.id).map((a) => ({ at: a.at, icon: History, text: a.summary ?? a.type, who: '', open: undefined })),
  ].sort((a, b) => b.at.localeCompare(a.at)), [notes, emails, events, tasks, ws.activity, rec.id]);
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
      <Toolbar>
        <Button size="sm" variant="ghost" onClick={onBack}>Contacts</Button><span className="text-text-2">/</span><span className="text-[13px] font-medium">{contactName(c)}</span>
        <span className="flex-1" /><SaveState />
        <Button size="sm" icon={Mail} onClick={() => openApp('mail')}>Email</Button>
        <Button size="sm" onClick={() => setEdit(true)}>Edit</Button>
        <IconBtn icon={Trash2} label="Delete contact" onClick={async () => { if (await ws.save([ws.remove(rec)], [{ app: 'crm', type: 'crm.contact_deleted', record_id: rec.id, summary: `Deleted contact ${contactName(c)}` }])) onBack(); }} />
      </Toolbar>
      <div className="grid gap-4 p-4 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <section className="rounded-lg border border-line bg-surface p-4">
            <div className="flex items-center gap-3"><Avatar name={contactName(c)} email={c.email} size={44} /><div><h2 className="font-display text-[18px] font-semibold">{contactName(c)}</h2><p className="text-[12.5px] text-text-2">{c.title}{company ? ` · ${company.data.name}` : ''}</p></div></div>
            <dl className="mt-4 space-y-2 text-[13px]">
              <div className="flex gap-2"><dt className="w-24 text-text-2">Email</dt><dd className="min-w-0 flex-1 truncate">{c.email}</dd></div>
              <div className="flex gap-2"><dt className="w-24 text-text-2">Phone</dt><dd>{c.phone || '—'}</dd></div>
              <div className="flex gap-2"><dt className="w-24 text-text-2">Company</dt><dd>{company ? <button className="text-brand-text hover:underline" onClick={() => onOpen(company.id)}>{company.data.name}</button> : '—'}</dd></div>
              <div className="flex items-center gap-2"><dt className="w-24 text-text-2">Stage</dt><dd><Select aria-label="Lifecycle stage" className="h-8" value={c.stage} onChange={(e) => void save({ stage: e.target.value as Lifecycle }, `Stage of ${contactName(c)} changed to ${LIFECYCLE.find((l) => l.key === e.target.value)!.label}`, 'crm.stage_changed')}>{LIFECYCLE.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</Select></dd></div>
              <div className="flex gap-2"><dt className="w-24 text-text-2">Owner</dt><dd>{c.owner}</dd></div>
              <div className="flex gap-2"><dt className="w-24 text-text-2">Source</dt><dd>{c.source || '—'}</dd></div>
            </dl>
          </section>
          <section className="rounded-lg border border-line bg-surface p-4">
            <h3 className="mb-2 text-[13px] font-semibold">Tags</h3>
            <div className="flex flex-wrap gap-1.5">{c.tags.map((t) => <span key={t} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[12px]">{t}<button aria-label={`Remove tag ${t}`} onClick={() => void save({ tags: c.tags.filter((x) => x !== t) }, `Tag "${t}" removed`)}><X size={11} aria-hidden /></button></span>)}</div>
            <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (tag.trim()) { void save({ tags: [...new Set([...c.tags, tag.trim()])] }, `Tag "${tag.trim()}" added`); setTag(''); } }}><Input aria-label="New tag" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Add tag" className="h-8" /><Button size="sm" type="submit">Add</Button></form>
          </section>
          <section className="rounded-lg border border-line bg-surface p-4">
            <h3 className="mb-2 text-[13px] font-semibold">Custom fields</h3>
            <dl className="space-y-1.5 text-[13px]">{Object.entries(c.custom).map(([k, v]) => (
              <div key={k} className="flex items-center gap-2"><dt className="w-28 truncate text-text-2">{k}</dt><dd className="min-w-0 flex-1"><Input aria-label={k} defaultValue={v} className="h-7" onBlur={(e) => e.target.value !== v && void save({ custom: { ...c.custom, [k]: e.target.value } }, `Field "${k}" updated`)} /></dd><IconBtn icon={X} label={`Remove field ${k}`} className="size-6" onClick={() => { const n = { ...c.custom }; delete n[k]; void save({ custom: n }, `Field "${k}" removed`); }} /></div>))}</dl>
            <form className="mt-2 grid grid-cols-[1fr_1fr_auto] gap-1" onSubmit={(e) => { e.preventDefault(); if (fieldKey.trim()) { void save({ custom: { ...c.custom, [fieldKey.trim()]: fieldVal } }, `Field "${fieldKey.trim()}" added`); setFieldKey(''); setFieldVal(''); } }}>
              <Input aria-label="Field name" value={fieldKey} onChange={(e) => setFieldKey(e.target.value)} placeholder="Field" className="h-8" /><Input aria-label="Field value" value={fieldVal} onChange={(e) => setFieldVal(e.target.value)} placeholder="Value" className="h-8" /><Button size="sm" type="submit">Add</Button>
            </form>
          </section>
          {deals.length > 0 && <section className="rounded-lg border border-line bg-surface p-4"><h3 className="mb-2 text-[13px] font-semibold">Deals</h3><ul className="space-y-1 text-[13px]">{deals.map((d) => <li key={d.id} className="flex justify-between gap-2"><span>{d.data.name}</span><span className="text-text-2">{money(d.data.value, d.data.currency)} · {DEAL_STAGES.find((s) => s.key === d.data.stage)!.label}</span></li>)}</ul></section>}
        </div>
        <div className="space-y-4">
          <section className="rounded-lg border border-line bg-surface p-4">
            <form onSubmit={async (e) => { e.preventDefault(); if (!note.trim()) return; const n = ws.draft<Note>('crm', 'note', { target_id: rec.id, body: note.trim(), author: 'You' }); if (await ws.save([n], [{ app: 'crm', type: 'crm.note_added', record_id: rec.id, summary: `Note added to ${contactName(c)}` }])) setNote(''); }}>
              <TextArea aria-label="New note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note about this contact" />
              <div className="mt-2 flex justify-end"><Button size="sm" type="submit" icon={StickyNote}>Add note</Button></div>
            </form>
            <form className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3" onSubmit={async (e) => {
              e.preventDefault(); if (!taskTitle.trim()) return;
              const t = ws.draft<Task>('projects', 'task', { title: taskTitle.trim(), project_id: null, status: 'todo', priority: 'medium', assignee: ME.email, due: taskDue, subtasks: [], depends_on: [], comments: [], contact_id: rec.id, order: Date.now() });
              if (await ws.save([t], [{ app: 'crm', type: 'crm.task_created', record_id: rec.id, summary: `Task "${t.data.title}" for ${contactName(c)}` }])) setTaskTitle('');
            }}>
              <Input aria-label="New task for this contact" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="Create a task for this contact" className="min-w-[200px] flex-1" />
              <Input aria-label="Task due date" type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} className="w-40" />
              <Button type="submit" icon={ListTodo}>Add task</Button>
            </form>
          </section>
          <section className="rounded-lg border border-line bg-surface p-4">
            <h3 className="mb-3 text-[13px] font-semibold">Activity history</h3>
            {timeline.length === 0 ? <p className="text-[13px] text-text-2">No activity yet.</p> : (
              <ol className="relative space-y-3 border-l border-line pl-4">{timeline.map((t, i) => (
                <li key={i} className="relative text-[13px]"><span className="absolute -left-[25px] grid size-[18px] place-items-center rounded-full border border-line bg-surface"><t.icon size={10} aria-hidden /></span>
                  <div className="flex gap-2"><span className="flex-1">{t.open ? <button onClick={t.open} className="text-left hover:underline">{t.text}</button> : t.text}</span><span className="shrink-0 text-[11.5px] text-text-2">{new Date(t.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></div>
                  {t.who && <div className="text-[11.5px] text-text-2">{t.who}</div>}</li>))}</ol>
            )}
          </section>
        </div>
      </div>
      {edit && <ContactModal rec={rec} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
    </div>
  );
}

function CompaniesTable({ onOpen }: { onOpen: (id: string) => void }) {
  const ws = useWorkplace();
  const [q, setQ] = useState(''); const [creating, setCreating] = useState(false);
  const list = ws.list<Company>('company').filter((c) => `${c.data.name} ${c.data.domain} ${c.data.industry} ${c.data.city}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.data.name.localeCompare(b.data.name));
  const contacts = ws.list<Contact>('contact'); const deals = ws.list<Deal>('deal');
  return (
    <>
      <Toolbar><h2 className="font-display text-[16px] font-semibold">Companies</h2><span className="flex-1" /><Search value={q} onChange={setQ} placeholder="Search companies" className="w-56" /><SaveState /><Button size="sm" variant="primary" icon={Plus} onClick={() => setCreating(true)}>New company</Button></Toolbar>
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[13px]">
          <thead className="sticky top-0 bg-surface"><tr className="text-left text-[12px] text-text-2">{['Company', 'Domain', 'Industry', 'Location', 'Contacts', 'Open deals', 'Tags'].map((h) => <th key={h} className="border-b border-line px-2 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{list.map((c) => (
            <tr key={c.id} className="hover:bg-hover">
              <td className="border-b border-line px-2 py-2"><button onClick={() => onOpen(c.id)} className="flex items-center gap-2 font-medium hover:underline"><span className="grid size-6 place-items-center rounded bg-surface-2 text-[11px] font-bold">{c.data.name[0]}</span>{c.data.name}</button></td>
              <td className="border-b border-line px-2 py-2"><span className="rounded border border-line px-1.5 text-brand-text">{c.data.domain}</span></td>
              <td className="border-b border-line px-2 py-2">{c.data.industry}</td>
              <td className="border-b border-line px-2 py-2 text-text-2">{c.data.city}, {c.data.country}</td>
              <td className="border-b border-line px-2 py-2">{contacts.filter((x) => x.data.company_id === c.id).length}</td>
              <td className="border-b border-line px-2 py-2">{money(deals.filter((d) => d.data.company_id === c.id && !['won', 'lost'].includes(d.data.stage)).reduce((n, d) => n + d.data.value, 0))}</td>
              <td className="border-b border-line px-2 py-2"><div className="flex gap-1">{c.data.tags.map((t) => <span key={t} className="rounded bg-surface-2 px-1.5 text-[11px]">{t}</span>)}</div></td>
            </tr>))}</tbody>
        </table>
        {list.length === 0 && <Empty icon={Building2} title="No companies match" />}
      </div>
      {creating && <CompanyModal onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); onOpen(id); }} />}
    </>
  );
}

function CompanyModal({ onClose, onSaved, rec }: { onClose: () => void; onSaved: (id: string) => void; rec?: Rec<Company> }) {
  const ws = useWorkplace();
  const [f, setF] = useState<Company>(rec?.data ?? { name: '', domain: '', industry: '', size: '1-10', city: '', country: '', tags: [], description: '' });
  const [err, setErr] = useState<string | null>(null);
  const set = (p: Partial<Company>) => setF((x) => ({ ...x, ...p }));
  return (
    <Modal title={rec ? 'Edit company' : 'New company'} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => {
      if (!f.name.trim()) { setErr('Enter the company name.'); return; }
      if (ws.list<Company>('company', (c) => c.id !== rec?.id && !!c.data.domain && c.data.domain.toLowerCase() === f.domain.trim().toLowerCase()).length) { setErr('Another company already uses this domain.'); return; }
      const c = rec ? ws.patch(rec, f) : ws.draft('crm', 'company', f);
      if (await ws.save([c], [{ app: 'crm', type: rec ? 'crm.company_updated' : 'crm.company_created', record_id: c.id, summary: `${rec ? 'Updated' : 'Created'} company ${f.name}` }])) onSaved(c.id!);
    }}>Save company</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Field label="Name" error={err}><Input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field></div>
        <Field label="Domain"><Input value={f.domain} onChange={(e) => set({ domain: e.target.value })} placeholder="company.example" /></Field>
        <Field label="Industry"><Input value={f.industry} onChange={(e) => set({ industry: e.target.value })} /></Field>
        <Field label="City"><Input value={f.city} onChange={(e) => set({ city: e.target.value })} /></Field>
        <Field label="Country"><Input value={f.country} onChange={(e) => set({ country: e.target.value })} /></Field>
        <Field label="Size"><Select value={f.size} onChange={(e) => set({ size: e.target.value })}>{['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'].map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Tags (comma separated)"><Input value={f.tags.join(', ')} onChange={(e) => set({ tags: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
        <div className="col-span-2"><Field label="Description"><TextArea rows={2} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field></div>
      </div>
    </Modal>
  );
}

function CompanyDetail({ rec, onBack, onOpen }: { rec: Rec<Company>; onBack: () => void; onOpen: (id: string) => void }) {
  const ws = useWorkplace();
  const [edit, setEdit] = useState(false); const [addContact, setAddContact] = useState(false); const [link, setLink] = useState('');
  const people = ws.list<Contact>('contact', (c) => c.data.company_id === rec.id);
  const unlinked = ws.list<Contact>('contact', (c) => c.data.company_id !== rec.id);
  const deals = ws.list<Deal>('deal', (d) => d.data.company_id === rec.id);
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
      <Toolbar><Button size="sm" variant="ghost" onClick={onBack}>Companies</Button><span className="text-text-2">/</span><span className="text-[13px] font-medium">{rec.data.name}</span><span className="flex-1" /><SaveState /><Button size="sm" onClick={() => setEdit(true)}>Edit</Button>
        <IconBtn icon={Trash2} label="Delete company" onClick={async () => { if (await ws.save([...people.map((p) => ws.patch(p, { company_id: null })), ws.remove(rec)], [{ app: 'crm', type: 'crm.company_deleted', record_id: rec.id, summary: `Deleted company ${rec.data.name}` }])) onBack(); }} /></Toolbar>
      <div className="grid gap-4 p-4 lg:grid-cols-[320px_1fr]">
        <section className="rounded-lg border border-line bg-surface p-4 text-[13px]">
          <h2 className="font-display text-[18px] font-semibold">{rec.data.name}</h2>
          <p className="mt-1 text-text-2">{rec.data.description}</p>
          <dl className="mt-3 space-y-1.5">{[['Domain', rec.data.domain], ['Industry', rec.data.industry], ['Size', rec.data.size], ['Location', `${rec.data.city}, ${rec.data.country}`], ['Tags', rec.data.tags.join(', ')]].map(([k, v]) => <div key={k} className="flex gap-2"><dt className="w-20 text-text-2">{k}</dt><dd>{v || '—'}</dd></div>)}</dl>
        </section>
        <div className="space-y-4">
          <section className="rounded-lg border border-line bg-surface p-4">
            <div className="mb-2 flex items-center gap-2"><h3 className="flex-1 text-[13px] font-semibold">People ({people.length})</h3><Button size="sm" icon={UserPlus} onClick={() => setAddContact(true)}>New contact</Button></div>
            <ul className="divide-y divide-line">{people.map((p) => <li key={p.id} className="flex items-center gap-2 py-2 text-[13px]"><Avatar name={contactName(p.data)} email={p.data.email} size={24} /><button onClick={() => onOpen(p.id)} className="flex-1 text-left font-medium hover:underline">{contactName(p.data)}</button><span className="text-text-2">{p.data.title}</span><IconBtn icon={X} label={`Remove ${contactName(p.data)} from company`} className="size-6" onClick={() => void ws.save([ws.patch(p, { company_id: null })], [{ app: 'crm', type: 'crm.contact_unlinked', record_id: p.id, summary: `${contactName(p.data)} removed from ${rec.data.name}` }])} /></li>)}</ul>
            <div className="mt-2 flex gap-2"><Select aria-label="Associate an existing contact" value={link} onChange={(e) => setLink(e.target.value)}><option value="">Associate an existing contact…</option>{unlinked.map((c) => <option key={c.id} value={c.id}>{contactName(c.data)} ({c.data.email})</option>)}</Select>
              <Button disabled={!link} onClick={async () => { const c = ws.get(link) as Rec<Contact>; if (await ws.save([ws.patch(c, { company_id: rec.id })], [{ app: 'crm', type: 'crm.contact_linked', record_id: c.id, summary: `${contactName(c.data)} associated with ${rec.data.name}` }])) setLink(''); }}>Associate</Button></div>
          </section>
          <section className="rounded-lg border border-line bg-surface p-4"><h3 className="mb-2 text-[13px] font-semibold">Deals</h3>{deals.length === 0 ? <p className="text-[13px] text-text-2">No deals yet.</p> : <ul className="space-y-1 text-[13px]">{deals.map((d) => <li key={d.id} className="flex justify-between"><span>{d.data.name}</span><span className="text-text-2">{money(d.data.value)} · {DEAL_STAGES.find((s) => s.key === d.data.stage)!.label}</span></li>)}</ul>}</section>
        </div>
      </div>
      {edit && <CompanyModal rec={rec} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
      {addContact && <ContactModal presetCompany={rec.id} onClose={() => setAddContact(false)} onSaved={(id) => { setAddContact(false); onOpen(id); }} />}
    </div>
  );
}

function Pipeline({ onOpen }: { onOpen: (id: string) => void }) {
  const ws = useWorkplace();
  const deals = ws.list<Deal>('deal');
  const companies = new Map(ws.list<Company>('company').map((c) => [c.id, c]));
  const [creating, setCreating] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const open = deals.filter((d) => !['won', 'lost'].includes(d.data.stage));
  const weighted = open.reduce((n, d) => n + d.data.value * DEAL_STAGES.find((s) => s.key === d.data.stage)!.p, 0);
  const move = (d: Rec<Deal>, stage: DealStage) => d.data.stage !== stage && ws.save([ws.patch(d, { stage })], [{ app: 'crm', type: 'crm.deal_stage_changed', record_id: d.id, summary: `Deal "${d.data.name}" moved to ${DEAL_STAGES.find((s) => s.key === stage)!.label}`, payload: { stage } }]);
  return (
    <>
      <Toolbar><h2 className="font-display text-[16px] font-semibold">Partnerships pipeline</h2><span className="text-[12.5px] text-text-2">Open {money(open.reduce((n, d) => n + d.data.value, 0))} · Weighted {money(weighted)}</span><span className="flex-1" /><SaveState /><Button size="sm" variant="primary" icon={Plus} onClick={() => setCreating(true)}>New deal</Button></Toolbar>
      <div className="scroll-thin flex min-h-0 flex-1 gap-3 overflow-x-auto p-4">
        {DEAL_STAGES.map((s) => { const col = deals.filter((d) => d.data.stage === s.key); return (
          <section key={s.key} aria-label={s.label} onDragOver={(e) => { e.preventDefault(); setOver(s.key); }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); setOver(null); const d = ws.get(e.dataTransfer.getData('text/x-deal')) as Rec<Deal> | undefined; if (d) void move(d, s.key); }}
            className={cx('flex w-64 shrink-0 flex-col rounded-lg bg-surface-2 p-2', over === s.key && 'ring-2 ring-brand')}>
            <header className="mb-2 px-1"><div className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: s.colour }} /><h3 className="flex-1 text-[13px] font-semibold">{s.label}</h3><span className="text-[12px] text-text-2">{col.length}</span></div><div className="text-[12px] text-text-2">{money(col.reduce((n, d) => n + d.data.value, 0))}</div></header>
            <ul className="space-y-2">{col.map((d) => (
              <li key={d.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/x-deal', d.id)} className="cursor-grab rounded-md border border-line bg-surface p-2.5 shadow-card">
                <div className="text-[13px] font-medium">{d.data.name}</div>
                <div className="mt-1 text-[12px] text-text-2">{companies.get(d.data.company_id ?? '')?.data.name ?? 'No company'}</div>
                <div className="mt-1.5 flex items-center justify-between text-[12px]"><span className="font-semibold">{money(d.data.value, d.data.currency)}</span>{d.data.close_date && <span className="text-text-2">{fmtDate(d.data.close_date, { day: 'numeric', month: 'short' })}</span>}</div>
                <div className="mt-2 flex gap-1">
                  <Select aria-label={`Stage of ${d.data.name}`} className="h-7 text-[12px]" value={d.data.stage} onChange={(e) => void move(d, e.target.value as DealStage)}>{DEAL_STAGES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</Select>
                  {d.data.contact_id && <IconBtn icon={ContactIcon} label="Open contact" className="size-7" onClick={() => onOpen(d.data.contact_id!)} />}
                </div>
              </li>))}</ul>
          </section>); })}
      </div>
      {creating && <DealModal onClose={() => setCreating(false)} />}
    </>
  );
}

function DealModal({ onClose }: { onClose: () => void }) {
  const ws = useWorkplace();
  const [f, setF] = useState<Deal>({ name: '', company_id: '', contact_id: '', value: 0, currency: 'USD', stage: 'qualify', close_date: addDays(todayIn(WORK_TZ), 30), pipeline: 'Partnerships' });
  const [err, setErr] = useState<string | null>(null);
  const set = (p: Partial<Deal>) => setF((x) => ({ ...x, ...p }));
  return (
    <Modal title="New deal" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => {
      if (!f.name.trim()) { setErr('Name the deal.'); return; } if (!(f.value >= 0)) { setErr('Value must be zero or more.'); return; }
      const d = ws.draft('crm', 'deal', { ...f, company_id: f.company_id || null, contact_id: f.contact_id || null });
      if (await ws.save([d], [{ app: 'crm', type: 'crm.deal_created', record_id: d.id, summary: `Deal "${f.name}" created` }])) onClose();
    }}>Create deal</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Field label="Deal name" error={err}><Input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field></div>
        <Field label="Company"><Select value={f.company_id ?? ''} onChange={(e) => set({ company_id: e.target.value })}><option value="">None</option>{ws.list<Company>('company').map((c) => <option key={c.id} value={c.id}>{c.data.name}</option>)}</Select></Field>
        <Field label="Contact"><Select value={f.contact_id ?? ''} onChange={(e) => set({ contact_id: e.target.value })}><option value="">None</option>{ws.list<Contact>('contact').map((c) => <option key={c.id} value={c.id}>{contactName(c.data)}</option>)}</Select></Field>
        <Field label="Value (USD)"><Input type="number" min={0} value={f.value} onChange={(e) => set({ value: Number(e.target.value) })} /></Field>
        <Field label="Stage"><Select value={f.stage} onChange={(e) => set({ stage: e.target.value as DealStage })}>{DEAL_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></Field>
        <Field label="Expected close"><Input type="date" value={f.close_date} onChange={(e) => set({ close_date: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function Duplicates({ groups, onOpen }: { groups: Rec<Contact>[][]; onOpen: (id: string) => void }) {
  const ws = useWorkplace();
  const [primary, setPrimary] = useState<Record<number, string>>({});
  return (
    <>
      <Toolbar><h2 className="font-display text-[16px] font-semibold">Duplicate management</h2><span className="text-[12.5px] text-text-2">Matched on email, or first initial + last name at the same company.</span><span className="flex-1" /><SaveState /></Toolbar>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
        {groups.length === 0 ? <Empty icon={GitMerge} title="No duplicates found" body="Your contacts look clean." /> : groups.map((g, i) => {
          const keep = primary[i] ?? g.slice().sort((a, b) => Object.keys(b.data.custom).length + b.data.tags.length - (Object.keys(a.data.custom).length + a.data.tags.length))[0].id;
          return (
            <section key={g.map((x) => x.id).join()} className="mb-4 rounded-lg border border-line bg-surface p-4">
              <h3 className="mb-2 text-[13px] font-semibold">Possible duplicate: {g.length} records</h3>
              <ul className="space-y-1.5">{g.map((c) => (
                <li key={c.id} className="flex items-center gap-3 text-[13px]"><input type="radio" name={`keep-${i}`} checked={keep === c.id} onChange={() => setPrimary((p) => ({ ...p, [i]: c.id }))} aria-label={`Keep ${contactName(c.data)} as the main record`} />
                  <button onClick={() => onOpen(c.id)} className="font-medium hover:underline">{contactName(c.data)}</button><span className="text-text-2">{c.data.email}</span><span className="text-text-2">{c.data.title}</span><span className="text-text-2">{c.data.source}</span></li>))}</ul>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="primary" icon={GitMerge} onClick={async () => { const p = g.find((x) => x.id === keep)!; await ws.save(mergeChanges(ws, p, g.filter((x) => x.id !== keep)), [{ app: 'crm', type: 'crm.merged', record_id: p.id, summary: `Merged ${g.length - 1} duplicate${g.length > 2 ? 's' : ''} into ${contactName(p.data)}` }]); }}>Merge into selected</Button>
                <Button size="sm" variant="ghost" icon={Copy} onClick={() => void ws.save(g.map((c) => ws.patch(c, { tags: [...new Set([...c.data.tags, 'Not a duplicate'])], custom: { ...c.data.custom, 'Duplicate check': `Kept separate ${new Date().toLocaleDateString('en-GB')}` }, email: c.data.email })))}>Not duplicates</Button>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}

function ImportModal({ onClose }: { onClose: () => void }) {
  const ws = useWorkplace();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [result, setResult] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const FIELDS = [['first', 'First name'], ['last', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['title', 'Job title'], ['company', 'Company'], ['stage', 'Lifecycle stage'], ['tags', 'Tags']] as const;
  const load = (text: string) => {
    const r = parseCsv(text); setRows(r);
    const header = r[0]?.map((h) => h.toLowerCase()) ?? [];
    const guess: Record<string, number> = {};
    FIELDS.forEach(([k, label]) => { const i = header.findIndex((h) => h.includes(label.toLowerCase().split(' ')[0]) || h === k); if (i >= 0) guess[k] = i; });
    setMap(guess);
  };
  const run = async () => {
    if (!rows) return;
    const existing = new Set(ws.list<Contact>('contact').map((c) => c.data.email.toLowerCase()));
    const companies = ws.list<Company>('company');
    const changes: Change[] = []; let skipped = 0; const reasons: string[] = [];
    const newCompanies = new Map<string, string>();
    for (const [n, r] of rows.slice(1).entries()) {
      const get = (k: string) => (map[k] !== undefined ? (r[map[k]] ?? '').trim() : '');
      const email = get('email');
      if (!EMAIL_RE.test(email)) { skipped++; reasons.push(`Row ${n + 2}: invalid or missing email`); continue; }
      if (existing.has(email.toLowerCase())) { skipped++; reasons.push(`Row ${n + 2}: ${email} already exists`); continue; }
      existing.add(email.toLowerCase());
      const coName = get('company');
      let company_id: string | null = null;
      if (coName) {
        company_id = companies.find((c) => c.data.name.toLowerCase() === coName.toLowerCase())?.id ?? newCompanies.get(coName.toLowerCase()) ?? null;
        if (!company_id) { const c = ws.draft<Company>('crm', 'company', { name: coName, domain: email.split('@')[1] ?? '', industry: '', size: '1-10', city: '', country: '', tags: ['Imported'] }); changes.push(c); newCompanies.set(coName.toLowerCase(), c.id); company_id = c.id; }
      }
      const stageRaw = get('stage').toLowerCase().replace(/\s+/g, '_');
      changes.push(ws.draft<Contact>('crm', 'contact', { first: get('first'), last: get('last'), email, phone: get('phone'), title: get('title'), company_id, stage: (LIFECYCLE.some((l) => l.key === stageRaw) ? stageRaw : 'lead') as Lifecycle, tags: [...new Set(['Imported', ...get('tags').split(/[;|]/).map((x) => x.trim()).filter(Boolean)])], custom: {}, source: 'CSV import', owner: 'Amara Okafor' }));
    }
    const created = changes.filter((c) => c.kind === 'contact').length;
    const ok = changes.length ? await ws.save(changes.slice(0, 200), [{ app: 'crm', type: 'crm.imported', summary: `Imported ${created} contacts from CSV (${skipped} skipped)` }]) : true;
    setResult(ok ? `${created} contact${created === 1 ? '' : 's'} imported${newCompanies.size ? `, ${newCompanies.size} new compan${newCompanies.size === 1 ? 'y' : 'ies'}` : ''}. ${skipped} skipped.${reasons.length ? '\n' + reasons.slice(0, 8).join('\n') : ''}` : ws.error?.message ?? 'Import failed.');
  };
  const sample = 'First name,Last name,Email,Company,Job title,Lifecycle stage,Tags\nYaw,Boateng,yaw.boateng@goldcoastagri.example,Gold Coast Agri,Operations Manager,lead,Cold chain\nSarah,Lim,sarah.lim@harbourfinch.example,Harbour & Finch Legal,Associate,customer,Legal\nDaniel,Reyes,daniel.reyes@northwind-logistics.example,Northwind Logistics,COO,prospect,\nBroken,Row,not-an-email,,,,\n';
  return (
    <Modal title="Import contacts from CSV" wide onClose={onClose} footer={result ? <Button variant="primary" onClick={onClose}>Done</Button> : <><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!rows || map.email === undefined} onClick={run}>Import {rows ? rows.length - 1 : 0} rows</Button></>}>
      {result ? <p className="whitespace-pre-line text-[13.5px]">{result}</p> : !rows ? (
        <div className="space-y-3 text-[13.5px]">
          <p>Choose a CSV file with a header row. Existing emails are skipped, invalid rows are reported, and new companies are created automatically.</p>
          <div className="flex gap-2"><Button icon={Upload} onClick={() => file.current?.click()}>Choose CSV file</Button><Button variant="ghost" onClick={() => load(sample)}>Use the practice sample file</Button></div>
          <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(load); }} />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[13px] text-text-2">Match each CRM field to a column in your file.</p>
          <div className="grid gap-2 sm:grid-cols-2">{FIELDS.map(([k, label]) => (
            <Field key={k} label={label}><Select value={map[k] ?? ''} onChange={(e) => setMap((m) => { const n = { ...m }; if (e.target.value === '') delete n[k]; else n[k] = Number(e.target.value); return n; })}><option value="">Do not import</option>{rows[0].map((h, i) => <option key={i} value={i}>{h}</option>)}</Select></Field>))}</div>
          <div className="overflow-auto rounded border border-line"><table className="w-full text-[12px]"><tbody>{rows.slice(0, 5).map((r, i) => <tr key={i} className={i === 0 ? 'bg-surface-2 font-semibold' : ''}>{r.map((c, j) => <td key={j} className="border-b border-line px-2 py-1">{c}</td>)}</tr>)}</tbody></table></div>
        </div>
      )}
    </Modal>
  );
}
export const projectName = (ws: WorkplaceStore, id: string | null) => (id ? (ws.get(id)?.data as unknown as Project | undefined)?.name : undefined);
