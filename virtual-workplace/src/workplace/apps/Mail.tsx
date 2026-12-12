/** JOVLIS Mail: folders, threads, compose, templates, internal attachments, search and scripted replies. */
import { useEffect, useMemo, useState } from 'react';
import { Archive, CalendarPlus, FileText, Folder as FolderIcon, FolderPlus, Forward, Inbox, ListTodo, Mail as MailIcon, MailOpen, Paperclip, PenSquare, Reply, ReplyAll, Send, Star, Trash2, X, FileStack } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useWorkplace } from '../context';
import { AppFrame, Avatar, Empty, ErrorBar, Field, IconBtn, Input, Modal, RailItem, RailLabel, SaveState, Search, Select, Toolbar, cx } from '../kit';
import { addDays, displayName, escapeHtml, fmtWhen, htmlToText, ME, WORK_TZ, todayIn, zoned, type CalEvent, type Doc, type DriveFile, type Email, type Template } from '../model';
import { peopleSuggestions, quote, sendEmail, SAFE_DOMAIN } from '../actions';
import { EventEditor, FollowUpModal } from './Calendar';
import { openApp, useFocus } from '../nav';
import type { Rec } from '../store';

const SYSTEM = [
  { key: 'inbox', label: 'Inbox', icon: Inbox },
  { key: 'starred', label: 'Starred', icon: Star },
  { key: 'sent', label: 'Sent', icon: Send },
  { key: 'drafts', label: 'Drafts', icon: PenSquare },
  { key: 'archive', label: 'Archive', icon: Archive },
  { key: 'trash', label: 'Trash', icon: Trash2 },
];

interface ComposeState { id?: string; to: string; cc: string; subject: string; body: string; thread_id?: string; in_reply_to?: string | null; attachments: Email['attachments'] }

export function MailApp() {
  const ws = useWorkplace();
  const [folder, setFolder] = useState('inbox');
  const [q, setQ] = useState('');
  const [thread, setThread] = useState<string | null>(null);
  const [compose, setCompose] = useState<ComposeState | null>(null);
  const [newFolder, setNewFolder] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const focus = useFocus('mail');
  const emails = ws.list<Email>('email');
  useEffect(() => { if (focus) { const e = ws.get(focus) as Rec<Email> | undefined; if (e) { setFolder(e.data.folder); setThread(e.data.thread_id); } } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const custom = useMemo(() => [...new Set([...ws.list<{ name: string }>('mail_folder').map((f) => f.data.name), ...emails.map((e) => e.data.folder).filter((f) => !SYSTEM.some((s) => s.key === f))])].sort(), [ws, emails]);
  const inFolder = emails.filter((e) => (folder === 'starred' ? e.data.starred && e.data.folder !== 'trash' : e.data.folder === folder));
  const ql = q.trim().toLowerCase();
  const matched = ql ? emails.filter((e) => e.data.folder !== 'trash' && `${e.data.subject} ${e.data.from.name} ${e.data.from.email} ${e.data.to.join(' ')} ${htmlToText(e.data.body)}`.toLowerCase().includes(ql)) : inFolder;
  const threads = useMemo(() => {
    const map = new Map<string, Rec<Email>[]>();
    for (const e of matched) map.set(e.data.thread_id, [...(map.get(e.data.thread_id) ?? []), e]);
    return [...map.values()].map((msgs) => msgs.sort((a, b) => a.data.at.localeCompare(b.data.at))).sort((a, b) => b[b.length - 1].data.at.localeCompare(a[a.length - 1].data.at));
  }, [matched]);
  const unread = emails.filter((e) => e.data.folder === 'inbox' && !e.data.read).length;
  const threadMsgs = thread ? emails.filter((e) => e.data.thread_id === thread && e.data.folder !== 'drafts').sort((a, b) => a.data.at.localeCompare(b.data.at)) : [];

  const openThread = async (msgs: Rec<Email>[]) => {
    const last = msgs[msgs.length - 1];
    if (last.data.folder === 'drafts') { setCompose({ id: last.id, to: last.data.to.join(', '), cc: last.data.cc.join(', '), subject: last.data.subject, body: htmlToText(last.data.body), thread_id: last.data.thread_id, in_reply_to: last.data.in_reply_to, attachments: last.data.attachments }); return; }
    setThread(last.data.thread_id);
    const unreadMsgs = ws.list<Email>('email', (e) => e.data.thread_id === last.data.thread_id && !e.data.read);
    if (unreadMsgs.length) await ws.save(unreadMsgs.map((m) => ws.patch(m, { read: true })), [{ app: 'mail', type: 'mail.read', record_id: last.id, summary: `Read "${last.data.subject}"` }]);
  };
  const move = async (msgs: Rec<Email>[], to: string) => { await ws.save(msgs.map((m) => ws.patch(m, { folder: to })), [{ app: 'mail', type: 'mail.moved', record_id: msgs[0].id, summary: `Moved "${msgs[0].data.subject}" to ${to}`, payload: { folder: to } }]); setThread(null); };

  return (
    <AppFrame label="JOVLIS Mail" rail={
      <div className="p-3">
        <Button variant="primary" icon={PenSquare} className="w-full" onClick={() => setCompose({ to: '', cc: '', subject: '', body: '', attachments: [] })}>Compose</Button>
        <div className="mt-3 space-y-0.5">
          {SYSTEM.map((f) => <RailItem key={f.key} icon={f.icon} label={f.label} active={!ql && folder === f.key} count={f.key === 'inbox' ? unread : f.key === 'drafts' ? emails.filter((e) => e.data.folder === 'drafts').length : undefined} onClick={() => { setFolder(f.key); setThread(null); setQ(''); }} />)}
        </div>
        <RailLabel action={<IconBtn icon={FolderPlus} label="New folder" onClick={() => setNewFolder(true)} className="size-6" />}>Folders</RailLabel>
        <div className="space-y-0.5">{custom.length === 0 ? <p className="px-2.5 text-[12px] text-text-2">No folders yet.</p> : custom.map((f) => <RailItem key={f} icon={FolderIcon} label={f} active={!ql && folder === f} onClick={() => { setFolder(f); setThread(null); setQ(''); }} />)}</div>
        <RailLabel>Tools</RailLabel>
        <RailItem icon={FileStack} label="Templates" onClick={() => setTplOpen(true)} count={ws.list('template').length} />
        <p className="mt-4 px-2.5 text-[11.5px] text-text-2">Practice mailbox. Mail only reaches fictional colleagues and clients (.example). Replies are scripted.</p>
      </div>
    }>
      <ErrorBar />
      <Toolbar>
        <Search value={q} onChange={setQ} placeholder="Search mail" className="w-full max-w-md" />
        <span className="flex-1" />
        <SaveState />
        <Button size="sm" variant="primary" icon={PenSquare} className="md:hidden" onClick={() => setCompose({ to: '', cc: '', subject: '', body: '', attachments: [] })}>Compose</Button>
      </Toolbar>
      <div className="flex min-h-0 flex-1">
        <ul aria-label="Conversations" className={cx('scroll-thin w-full shrink-0 overflow-y-auto border-r border-line bg-surface lg:w-[360px]', thread && 'hidden lg:block')}>
          {threads.length === 0 && <li><Empty icon={MailOpen} title={ql ? 'No mail matches your search' : 'Nothing here'} body={ql ? 'Try a name, subject or a word from the message.' : 'Messages you move here will appear in this list.'} /></li>}
          {threads.map((msgs) => {
            const last = msgs[msgs.length - 1]; const first = msgs[0];
            const isUnread = msgs.some((m) => !m.data.read);
            const who = last.data.folder === 'sent' || last.data.folder === 'drafts' ? `To: ${last.data.to.map(displayName).join(', ')}` : last.data.from.name;
            return (
              <li key={first.data.thread_id}>
                <button onClick={() => void openThread(msgs)} aria-current={thread === first.data.thread_id ? 'true' : undefined}
                  className={cx('flex w-full gap-3 border-b border-line px-3 py-3 text-left hover:bg-hover', thread === first.data.thread_id && 'bg-hover')}>
                  <Avatar email={last.data.folder === 'sent' ? last.data.to[0] : last.data.from.email} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2"><span className={cx('min-w-0 flex-1 truncate text-[13.5px]', isUnread && 'font-semibold')}>{last.data.folder === 'drafts' && <span className="text-danger-text">Draft · </span>}{who}{msgs.length > 1 && <span className="text-text-2"> ({msgs.length})</span>}</span><span className="shrink-0 text-[11.5px] text-text-2">{fmtWhen(last.data.at)}</span></span>
                    <span className={cx('block truncate text-[13px]', isUnread ? 'font-semibold' : 'text-text')}>{first.data.subject}</span>
                    <span className="block truncate text-[12.5px] text-text-2">{htmlToText(last.data.body).slice(0, 120)}</span>
                    <span className="mt-1 flex gap-1">{last.data.labels.map((l) => <span key={l} className="rounded bg-surface-2 px-1.5 text-[10.5px] text-text-2">{l}</span>)}{msgs.some((m) => m.data.attachments.length) && <Paperclip size={12} aria-label="Has attachments" className="text-text-2" />}{msgs.some((m) => m.data.starred) && <Star size={12} aria-label="Starred" className="fill-[var(--gold)] text-[var(--gold)]" />}{isUnread && <span className="ml-auto size-2 self-center rounded-full bg-brand" aria-label="Unread" />}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <section aria-label="Message" className={cx('scroll-thin min-w-0 flex-1 overflow-y-auto', !thread && 'hidden lg:block')}>
          {threadMsgs.length === 0 ? <Empty icon={MailIcon} title="Select a conversation" body="Open a message to read, reply, schedule a meeting or turn it into a task." />
            : <ThreadView msgs={threadMsgs} custom={custom} onBack={() => setThread(null)} onMove={move} onCompose={setCompose} />}
        </section>
      </div>
      {compose && <Composer initial={compose} onClose={() => setCompose(null)} />}
      {newFolder && <NameModal title="New mail folder" label="Folder name" onClose={() => setNewFolder(false)} onSave={async (name) => { if (await ws.save([ws.draft('mail', 'mail_folder', { name })], [{ app: 'mail', type: 'mail.folder_created', summary: `Mail folder "${name}" created` }])) { setNewFolder(false); setFolder(name); } }} />}
      {tplOpen && <Templates onClose={() => setTplOpen(false)} />}
    </AppFrame>
  );
}

function ThreadView({ msgs, custom, onBack, onMove, onCompose }: { msgs: Rec<Email>[]; custom: string[]; onBack: () => void; onMove: (m: Rec<Email>[], to: string) => Promise<void>; onCompose: (c: ComposeState) => void }) {
  const ws = useWorkplace();
  const last = msgs[msgs.length - 1];
  const original = msgs[0];
  const [schedule, setSchedule] = useState(false);
  const [task, setTask] = useState(false);
  const starred = msgs.some((m) => m.data.starred);
  const linkedEvent = ws.list<CalEvent>('event', (e) => msgs.some((m) => m.id === e.data.source_record))[0];
  const reply = (all: boolean) => {
    const target = [...msgs].reverse().find((m) => m.data.from.email !== ME.email) ?? last;
    const to = target.data.from.email === ME.email ? target.data.to : [target.data.from.email];
    const cc = all ? [...new Set([...target.data.to, ...target.data.cc].filter((x) => x !== ME.email && !to.includes(x)))] : [];
    onCompose({ to: to.join(', '), cc: cc.join(', '), subject: original.data.subject.startsWith('Re:') ? original.data.subject : `Re: ${original.data.subject}`, body: '', thread_id: original.data.thread_id, in_reply_to: target.id, attachments: [] });
  };
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6">
      <div className="mb-3 flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" className="lg:hidden" onClick={onBack}>Back</Button>
        <IconBtn icon={Reply} label="Reply" onClick={() => reply(false)} />
        <IconBtn icon={ReplyAll} label="Reply all" onClick={() => reply(true)} />
        <IconBtn icon={Forward} label="Forward" onClick={() => onCompose({ to: '', cc: '', subject: `Fwd: ${original.data.subject}`, body: '\n\n---------- Forwarded message ----------\n' + htmlToText(last.data.body), attachments: last.data.attachments })} />
        <IconBtn icon={Archive} label="Archive" onClick={() => void onMove(msgs, 'archive')} />
        <IconBtn icon={Trash2} label={last.data.folder === 'trash' ? 'Delete forever' : 'Move to trash'} onClick={() => (last.data.folder === 'trash' ? void ws.save(msgs.map((m) => ws.remove(m))).then(onBack) : void onMove(msgs, 'trash'))} />
        <IconBtn icon={Star} label={starred ? 'Unstar' : 'Star'} active={starred} onClick={() => void ws.save(msgs.map((m) => ws.patch(m, { starred: !starred })))} />
        <IconBtn icon={MailIcon} label="Mark as unread" onClick={() => void ws.save([ws.patch(last, { read: false })]).then(onBack)} />
        <label className="sr-only" htmlFor="mail-move">Move to folder</label>
        <Select id="mail-move" className="h-8 w-auto" value="" onChange={(e) => e.target.value && void onMove(msgs, e.target.value)}>
          <option value="">Move to…</option>{['inbox', 'archive', ...custom].map((f) => <option key={f} value={f}>{f === 'inbox' ? 'Inbox' : f === 'archive' ? 'Archive' : f}</option>)}
        </Select>
        <span className="flex-1" />
        <Button size="sm" icon={CalendarPlus} onClick={() => (linkedEvent ? openApp('calendar', linkedEvent.id) : setSchedule(true))}>{linkedEvent ? 'Open meeting' : 'Schedule meeting'}</Button>
        <Button size="sm" icon={ListTodo} onClick={() => setTask(true)}>Create task</Button>
      </div>
      <h2 className="mb-4 font-display text-[20px] font-semibold">{original.data.subject}</h2>
      <ol className="space-y-3">
        {msgs.map((m) => (
          <li key={m.id} className="rounded-lg border border-line bg-surface p-4">
            <div className="mb-3 flex items-start gap-3">
              <Avatar email={m.data.from.email} size={34} />
              <div className="min-w-0 flex-1 text-[13px]">
                <div><span className="font-semibold">{m.data.from.email === ME.email ? 'You' : m.data.from.name}</span> <span className="text-text-2">&lt;{m.data.from.email}&gt;</span></div>
                <div className="text-text-2">To {m.data.to.map(displayName).join(', ')}{m.data.cc.length ? ` · Cc ${m.data.cc.map(displayName).join(', ')}` : ''}</div>
              </div>
              <span className="shrink-0 text-[12px] text-text-2">{new Date(m.data.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </div>
            {/* Bodies are synthetic seed text or the student's own text, escaped on the way in. */}
            <div className="prose-mail text-[14px] leading-relaxed [&_blockquote]:mt-2 [&_blockquote]:border-l-2 [&_blockquote]:border-line [&_blockquote]:pl-3 [&_blockquote]:text-text-2 [&_p]:mb-2" dangerouslySetInnerHTML={{ __html: m.data.body }} />
            {m.data.attachments.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{m.data.attachments.map((a) => <button key={a.record_id} onClick={() => openApp(ws.get(a.record_id)?.kind === 'doc' ? 'documents' : 'drive', a.record_id)} className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[12.5px] hover:bg-hover"><Paperclip size={13} aria-hidden />{a.name}</button>)}</div>}
            {m.data.simulated && m.data.from.email !== ME.email && <p className="mt-2 text-[11.5px] text-text-2">Scripted reply from a fictional person.</p>}
          </li>
        ))}
      </ol>
      <div className="mt-4 flex gap-2"><Button icon={Reply} onClick={() => reply(false)}>Reply</Button><Button icon={ReplyAll} onClick={() => reply(true)}>Reply all</Button></div>
      {schedule && <EventEditor tz={WORK_TZ} onClose={() => setSchedule(false)} onSaved={(id) => { setSchedule(false); openApp('calendar', id); }}
        initial={{ title: original.data.subject.replace(/^(Re|Fwd):\s*/i, ''), start: zoned(addDays(todayIn(WORK_TZ), 1), '10:00', WORK_TZ), end: zoned(addDays(todayIn(WORK_TZ), 1), '10:30', WORK_TZ), attendees: [...new Set([ME.email, ...(original.data.scenario ? [original.data.scenario.exec_email, original.data.scenario.guest_email] : [original.data.from.email])])], busy: true, location: 'Video call', colour: '#2563EB', source_record: original.id, description: `Requested by ${original.data.from.name} by email.` }} />}
      {task && <FollowUpModal sourceId={original.id} onClose={() => setTask(false)} />}
    </div>
  );
}

const split = (s: string) => s.split(/[,;]\s*/).map((x) => x.trim()).filter(Boolean);
function Composer({ initial, onClose }: { initial: ComposeState; onClose: () => void }) {
  const ws = useWorkplace();
  const [c, setC] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [attach, setAttach] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<ComposeState>) => setC((x) => ({ ...x, ...p }));
  const templates = ws.list<Template>('template');
  const lastField = c.to.split(/[,;]/).pop()?.trim() ?? '';
  const sugg = lastField.length > 1 ? peopleSuggestions(ws).filter((p) => (p.name + p.email).toLowerCase().includes(lastField.toLowerCase())).slice(0, 5) : [];
  const toHtml = (t: string) => t.split(/\n{2,}/).map((x) => `<p>${escapeHtml(x).replace(/\n/g, '<br>')}</p>`).join('');
  const original = c.in_reply_to ? (ws.get(c.in_reply_to) as Rec<Email> | undefined) : undefined;
  const bodyHtml = () => toHtml(c.body) + (original ? quote(original.data) : '');
  const saveDraft = async () => {
    const data: Email = { folder: 'drafts', thread_id: c.thread_id ?? crypto.randomUUID(), from: { name: ME.name, email: ME.email }, to: split(c.to), cc: split(c.cc), subject: c.subject || '(no subject)', body: toHtml(c.body), at: new Date().toISOString(), read: true, starred: false, labels: [], attachments: c.attachments, in_reply_to: c.in_reply_to ?? null };
    const prev = c.id ? ws.get(c.id) : undefined;
    if (await ws.save([prev ? ws.patch(prev as Rec<Email>, data) : ws.draft('mail', 'email', data)], [{ app: 'mail', type: 'mail.draft_saved', summary: `Draft saved: "${data.subject}"` }])) onClose();
  };
  const send = async () => {
    setBusy(true);
    const r = await sendEmail(ws, { id: c.id, to: split(c.to), cc: split(c.cc), subject: c.subject, body: bodyHtml(), thread_id: c.thread_id, in_reply_to: c.in_reply_to, attachments: c.attachments });
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Could not send.'); else onClose();
  };
  const applyTemplate = (t: Rec<Template>) => {
    const to = split(c.to)[0]; const name = to ? displayName(to).split(' ')[0] : 'there';
    const threadIds = new Set(c.thread_id ? ws.list<Email>('email', (m) => m.data.thread_id === c.thread_id).map((m) => m.id) : []);
    const ev = ws.list<CalEvent>('event', (e) => !!e.data.source_record && threadIds.has(e.data.source_record))[0];
    const fill = (s: string) => s.replace(/\{\{name\}\}/g, name).replace(/\{\{subject\}\}/g, c.subject.replace(/^Re:\s*/, ''))
      .replace(/\{\{meeting\}\}/g, ev?.data.title ?? 'our meeting')
      .replace(/\{\{date\}\}/g, ev ? new Date(ev.data.start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: WORK_TZ }) : '[date]')
      .replace(/\{\{time\}\}/g, ev ? new Date(ev.data.start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: WORK_TZ }) : '[time]')
      .replace(/\{\{timezone\}\}/g, 'Lagos time');
    const plain = (h: string) => h.replace(/<\/p>\s*<p>/g, '\n\n').replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    set({ body: (c.body ? c.body + '\n\n' : '') + fill(plain(t.data.body)), subject: c.subject || fill(t.data.subject) });
  };
  const badTo = split(c.to + ',' + c.cc).filter((x) => !SAFE_DOMAIN.test(x));
  return (
    <Modal title={c.in_reply_to ? 'Reply' : 'New message'} wide onClose={onClose} footer={<>
      <Button variant="ghost" icon={Paperclip} onClick={() => setAttach(true)}>Attach from Drive</Button>
      <Select aria-label="Insert template" className="h-9 w-auto" value="" onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); if (t) applyTemplate(t); }}>
        <option value="">Insert template…</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.data.name}</option>)}
      </Select>
      <span className="flex-1" />
      <Button onClick={saveDraft}>Save draft</Button>
      <Button variant="primary" icon={Send} disabled={busy} onClick={send}>Send (simulated)</Button>
    </>}>
      <div className="space-y-2.5">
        <Field label="To" error={badTo.length ? `Only fictional .example addresses can receive mail: ${badTo.join(', ')}` : null}>
          <Input value={c.to} onChange={(e) => set({ to: e.target.value })} placeholder="name@company.example" />
        </Field>
        {sugg.length > 0 && <ul className="-mt-1 rounded-md border border-line bg-surface shadow-pop">{sugg.map((p) => <li key={p.email}><button onClick={() => set({ to: [...split(c.to).slice(0, -1), p.email].join(', ') + ', ' })} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-[13px] hover:bg-hover"><Avatar email={p.email} name={p.name} size={20} />{p.name}<span className="text-text-2">{p.email}</span></button></li>)}</ul>}
        <Field label="Cc"><Input value={c.cc} onChange={(e) => set({ cc: e.target.value })} /></Field>
        <Field label="Subject"><Input value={c.subject} onChange={(e) => set({ subject: e.target.value })} /></Field>
        <label className="block"><span className="sr-only">Message</span>
          <textarea value={c.body} onChange={(e) => set({ body: e.target.value })} rows={10} className="w-full rounded-md border border-line bg-surface p-3 text-[14px] outline-none focus:border-brand" placeholder="Write your message" /></label>
        {original && <p className="text-[12px] text-text-2">The previous message is quoted below your reply.</p>}
        {c.attachments.length > 0 && <div className="flex flex-wrap gap-2">{c.attachments.map((a) => <span key={a.record_id} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[12.5px]"><Paperclip size={13} aria-hidden />{a.name}<button aria-label={`Remove ${a.name}`} onClick={() => set({ attachments: c.attachments.filter((x) => x.record_id !== a.record_id) })}><X size={12} aria-hidden /></button></span>)}</div>}
        {err && <p role="alert" className="text-[12.5px] text-danger-text">{err}</p>}
      </div>
      {attach && <DrivePicker onClose={() => setAttach(false)} onPick={(r) => { set({ attachments: [...c.attachments.filter((x) => x.record_id !== r.id), { record_id: r.id, name: r.kind === 'doc' ? (r.data as unknown as Doc).title : (r.data as unknown as DriveFile).name }] }); setAttach(false); }} />}
    </Modal>
  );
}

export function DrivePicker({ onClose, onPick }: { onClose: () => void; onPick: (r: Rec) => void }) {
  const ws = useWorkplace();
  const [q, setQ] = useState('');
  const items = [...ws.list<Doc>('doc'), ...ws.list<DriveFile>('file')].filter((r) => !(r.data as { trashed?: boolean }).trashed)
    .map((r) => ({ r, name: r.kind === 'doc' ? (r.data as unknown as Doc).title : (r.data as unknown as DriveFile).name }))
    .filter((x) => x.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title="Attach from Drive" onClose={onClose}>
      <Search value={q} onChange={setQ} placeholder="Search Drive" />
      <ul className="mt-3 max-h-80 overflow-y-auto">{items.map(({ r, name }) => <li key={r.id}><button onClick={() => onPick(r)} className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[13px] hover:bg-hover"><FileText size={15} aria-hidden className="text-text-2" />{name}</button></li>)}</ul>
    </Modal>
  );
}

function Templates({ onClose }: { onClose: () => void }) {
  const ws = useWorkplace();
  const list = ws.list<Template>('template');
  const [edit, setEdit] = useState<{ rec?: Rec<Template>; name: string; subject: string; body: string } | null>(null);
  return (
    <Modal title="Email templates" wide onClose={onClose} footer={<Button icon={PenSquare} onClick={() => setEdit({ name: '', subject: '', body: '' })}>New template</Button>}>
      {edit ? (
        <div className="space-y-2.5">
          <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Subject" hint="Placeholders: {{name}} {{subject}} {{meeting}} {{date}} {{time}} {{timezone}}"><Input value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></Field>
          <Field label="Body"><textarea rows={8} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} className="w-full rounded-md border border-line bg-surface p-2 text-[13px]" /></Field>
          <div className="flex gap-2"><Button variant="primary" onClick={async () => {
            if (!edit.name.trim()) return;
            const data = { name: edit.name, subject: edit.subject, body: edit.body.split(/\n{2,}/).map((x) => `<p>${escapeHtml(x).replace(/\n/g, '<br>')}</p>`).join('') };
            if (await ws.save([edit.rec ? ws.patch(edit.rec, data) : ws.draft('mail', 'template', data)], [{ app: 'mail', type: 'mail.template_saved', summary: `Template "${edit.name}" saved` }])) setEdit(null);
          }}>Save template</Button><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button></div>
        </div>
      ) : (
        <ul className="divide-y divide-line">{list.map((t) => <li key={t.id} className="flex items-center gap-3 py-2.5"><div className="min-w-0 flex-1"><div className="text-[13.5px] font-medium">{t.data.name}</div><div className="truncate text-[12.5px] text-text-2">{t.data.subject}</div></div>
          <Button size="sm" onClick={() => setEdit({ rec: t, name: t.data.name, subject: t.data.subject, body: htmlToText(t.data.body.replace(/<\/p><p>/g, '\n\n')) })}>Edit</Button>
          <IconBtn icon={Trash2} label={`Delete ${t.data.name}`} onClick={() => void ws.save([ws.remove(t)])} /></li>)}</ul>
      )}
    </Modal>
  );
}

export function NameModal({ title, label, initial = '', onClose, onSave }: { title: string; label: string; initial?: string; onClose: () => void; onSave: (v: string) => void }) {
  const [v, setV] = useState(initial);
  return (
    <Modal title={title} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!v.trim()} onClick={() => onSave(v.trim())}>Save</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSave(v.trim()); }}><Field label={label}><Input value={v} onChange={(e) => setV(e.target.value)} maxLength={80} /></Field></form>
    </Modal>
  );
}
export const todayLagos = () => todayIn(WORK_TZ);
