/** JOVLIS Projects: projects, Kanban board with drag and drop, list view, my tasks, subtasks, dependencies, comments. */
import { useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckSquare, FolderKanban, KanbanSquare, Link2, List, ListTodo, MessageSquare, Plus, Trash2, User } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useWorkplace } from '../context';
import { AppFrame, Avatar, Empty, ErrorBar, Field, IconBtn, Input, Modal, RailItem, RailLabel, SaveState, Search, Select, TextArea, Toolbar, cx } from '../kit';
import { displayName, fmtDate, ME, TEAM, todayIn, WORK_TZ, type Priority, type Project, type Task, type TaskStatus } from '../model';
import { openApp, useFocus } from '../nav';
import { uuid, type Rec } from '../store';

export const STATUSES: { key: TaskStatus; label: string; colour: string }[] = [
  { key: 'todo', label: 'To do', colour: '#64748B' }, { key: 'in_progress', label: 'In progress', colour: '#0054C7' }, { key: 'review', label: 'In review', colour: '#F59E0B' }, { key: 'done', label: 'Done', colour: '#16A34A' },
];
const PRIORITY: Record<Priority, string> = { low: '#94A3B8', medium: '#0EA5E9', high: '#F59E0B', urgent: '#EF4444' };
const PEOPLE_OPTS = [{ email: ME.email, name: 'Me' }, ...TEAM.map((p) => ({ email: p.email, name: p.name }))];

export function ProjectsApp() {
  const ws = useWorkplace();
  const focus = useFocus('projects');
  const projects = ws.list<Project>('project');
  const [sel, setSel] = useState<string>('mine');
  const [mode, setMode] = useState<'board' | 'list'>('board');
  const [q, setQ] = useState('');
  const [who, setWho] = useState('');
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [newProject, setNewProject] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { if (!focus) return; const r = ws.get(focus); if (r?.kind === 'project') setSel(r.id); else if (r?.kind === 'task') { setSel((r.data as unknown as Task).project_id ?? 'mine'); setOpenTask(r.id); } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const allTasks = ws.list<Task>('task');
  const project = projects.find((p) => p.id === sel);
  let tasks = sel === 'mine' ? allTasks.filter((t) => t.data.assignee === ME.email) : allTasks.filter((t) => t.data.project_id === sel);
  if (q) tasks = tasks.filter((t) => t.data.title.toLowerCase().includes(q.toLowerCase()));
  if (who) tasks = tasks.filter((t) => t.data.assignee === who);
  tasks.sort((a, b) => (a.data.order ?? 0) - (b.data.order ?? 0) || (a.data.due ?? '9').localeCompare(b.data.due ?? '9'));
  const blockers = (t: Rec<Task>) => t.data.depends_on.map((id) => ws.get(id) as Rec<Task> | undefined).filter((d): d is Rec<Task> => !!d && d.data.status !== 'done');

  const setStatus = async (t: Rec<Task>, status: TaskStatus) => {
    if (status === 'done' && blockers(t).length) { setNotice(`"${t.data.title}" is blocked by: ${blockers(t).map((b) => b.data.title).join(', ')}. Finish those first.`); return; }
    if (t.data.status === status) return;
    setNotice(null);
    await ws.save([ws.patch(t, { status, order: Date.now() })], [{ app: 'projects', type: status === 'done' ? 'projects.task_completed' : 'projects.task_moved', record_id: t.id, summary: `"${t.data.title}" moved to ${STATUSES.find((s) => s.key === status)!.label}`, payload: { status } }]);
  };
  const addTask = async (status: TaskStatus, title: string) => {
    if (!title.trim()) return;
    const pid = sel === 'mine' ? projects[0]?.id ?? null : sel;
    const c = ws.draft<Task>('projects', 'task', { title: title.trim(), project_id: pid, status, priority: 'medium', assignee: ME.email, subtasks: [], depends_on: [], comments: [], order: Date.now() });
    await ws.save([c], [{ app: 'projects', type: 'projects.task_created', record_id: c.id, summary: `Task "${c.data.title}" created` }]);
  };
  const today = todayIn(WORK_TZ);
  const current = openTask ? (ws.get(openTask) as Rec<Task> | undefined) : undefined;

  return (
    <AppFrame label="JOVLIS Projects" rail={
      <div className="p-3">
        <Button variant="primary" icon={Plus} className="w-full" onClick={() => setNewProject(true)}>New project</Button>
        <div className="mt-3"><RailItem icon={User} label="My tasks" active={sel === 'mine'} count={allTasks.filter((t) => t.data.assignee === ME.email && t.data.status !== 'done').length} onClick={() => setSel('mine')} /></div>
        <RailLabel>Projects</RailLabel>
        <div className="space-y-0.5">{projects.map((p) => <RailItem key={p.id} colour={p.data.colour} label={p.data.name} active={sel === p.id} count={allTasks.filter((t) => t.data.project_id === p.id && t.data.status !== 'done').length} onClick={() => setSel(p.id)} />)}</div>
      </div>
    }>
      <ErrorBar />
      <Toolbar>
        <div className="min-w-0">
          <h2 className="truncate font-display text-[16px] font-semibold">{project?.data.name ?? 'My tasks'}</h2>
          {project && <p className="truncate text-[12px] text-text-2">{project.data.description}{project.data.due ? ` · Due ${fmtDate(project.data.due)}` : ''}</p>}
        </div>
        <span className="flex-1" />
        {project && <div className="hidden -space-x-1.5 sm:flex">{project.data.members.map((m) => <span key={m} title={displayName(m)}><Avatar email={m} size={26} /></span>)}</div>}
        <Search value={q} onChange={setQ} placeholder="Filter tasks" className="w-44" />
        <label className="sr-only" htmlFor="pj-who">Assignee</label>
        <Select id="pj-who" className="h-8 w-auto" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{PEOPLE_OPTS.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}</Select>
        <SaveState />
        <div role="radiogroup" aria-label="View" className="flex rounded-md border border-line p-0.5">
          <button role="radio" aria-checked={mode === 'board'} onClick={() => setMode('board')} className={cx('flex items-center gap-1 rounded px-2 py-1 text-[12.5px]', mode === 'board' ? 'bg-text text-bg' : 'text-text-2')}><KanbanSquare size={13} aria-hidden />Board</button>
          <button role="radio" aria-checked={mode === 'list'} onClick={() => setMode('list')} className={cx('flex items-center gap-1 rounded px-2 py-1 text-[12.5px]', mode === 'list' ? 'bg-text text-bg' : 'text-text-2')}><List size={13} aria-hidden />List</button>
        </div>
      </Toolbar>
      {notice && <p role="alert" className="flex shrink-0 items-center gap-2 border-b border-line bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-4 py-1.5 text-[12.5px]"><AlertTriangle size={14} aria-hidden className="text-warning" /><span className="flex-1">{notice}</span><button onClick={() => setNotice(null)}>Dismiss</button></p>}
      {projects.length === 0 ? <Empty icon={FolderKanban} title="No projects yet" action={<Button icon={Plus} onClick={() => setNewProject(true)}>New project</Button>} /> : mode === 'board' ? (
        <div className="scroll-thin flex min-h-0 flex-1 gap-3 overflow-x-auto p-4">
          {STATUSES.map((s) => {
            const col = tasks.filter((t) => t.data.status === s.key);
            return (
              <section key={s.key} aria-label={s.label} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/x-task'); const t = ws.get(id) as Rec<Task> | undefined; if (t) void setStatus(t, s.key); setDragging(null); }}
                className={cx('flex w-72 shrink-0 flex-col rounded-lg bg-surface-2 p-2', dragging && 'outline-dashed outline-1 outline-line')}>
                <header className="mb-2 flex items-center gap-2 px-1"><span aria-hidden className="size-2 rounded-full" style={{ background: s.colour }} /><h3 className="flex-1 text-[13px] font-semibold">{s.label}</h3><span className="text-[12px] text-text-2">{col.length}</span></header>
                <ul className="scroll-thin min-h-[40px] flex-1 space-y-2 overflow-y-auto">
                  {col.map((t) => {
                    const blocked = blockers(t).length > 0; const overdue = t.data.due && t.data.due < today && t.data.status !== 'done';
                    return (
                      <li key={t.id} draggable onDragStart={(e) => { e.dataTransfer.setData('text/x-task', t.id); setDragging(t.id); }} onDragEnd={() => setDragging(null)}>
                        <button onClick={() => setOpenTask(t.id)} className="w-full cursor-grab rounded-md border border-line bg-surface p-2.5 text-left shadow-card hover:border-brand active:cursor-grabbing">
                          <div className="flex items-start gap-2"><span className="flex-1 text-[13px] font-medium">{t.data.title}</span><Avatar email={t.data.assignee} size={22} /></div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px] text-text-2">
                            <span className="rounded px-1.5 py-0.5 font-medium capitalize" style={{ color: PRIORITY[t.data.priority], background: `color-mix(in srgb, ${PRIORITY[t.data.priority]} 14%, transparent)` }}>{t.data.priority}</span>
                            {t.data.due && <span className={cx('inline-flex items-center gap-0.5', overdue && 'font-semibold text-danger-text')}><CalendarDays size={11} aria-hidden />{fmtDate(t.data.due, { day: 'numeric', month: 'short' })}</span>}
                            {t.data.subtasks.length > 0 && <span className="inline-flex items-center gap-0.5"><CheckSquare size={11} aria-hidden />{t.data.subtasks.filter((x) => x.done).length}/{t.data.subtasks.length}</span>}
                            {t.data.comments.length > 0 && <span className="inline-flex items-center gap-0.5"><MessageSquare size={11} aria-hidden />{t.data.comments.length}</span>}
                            {blocked && <span className="inline-flex items-center gap-0.5 text-warning"><Link2 size={11} aria-hidden />Blocked</span>}
                            {sel === 'mine' && t.data.project_id && <span className="truncate">{(ws.get(t.data.project_id)?.data as unknown as Project | undefined)?.name}</span>}
                          </div>
                          <span className="sr-only">Status: {s.label}. Drag to another column or open to change.</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <QuickAdd onAdd={(title) => addTask(s.key, title)} />
              </section>
            );
          })}
        </div>
      ) : (
        <div className="scroll-thin min-h-0 flex-1 overflow-auto p-4">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-[13px]">
            <thead><tr className="text-left text-[12px] text-text-2">{['Task', 'Status', 'Priority', 'Assignee', 'Due', 'Depends on'].map((h) => <th key={h} className="border-b border-line px-2 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{tasks.map((t) => (
              <tr key={t.id} className="hover:bg-hover">
                <td className="border-b border-line px-2 py-2"><button onClick={() => setOpenTask(t.id)} className="font-medium hover:underline">{t.data.title}</button></td>
                <td className="border-b border-line px-2 py-1"><Select aria-label={`Status of ${t.data.title}`} className="h-8" value={t.data.status} onChange={(e) => void setStatus(t, e.target.value as TaskStatus)}>{STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></td>
                <td className="border-b border-line px-2 py-2 capitalize" style={{ color: PRIORITY[t.data.priority] }}>{t.data.priority}</td>
                <td className="border-b border-line px-2 py-2">{displayName(t.data.assignee)}</td>
                <td className={cx('border-b border-line px-2 py-2', t.data.due && t.data.due < today && t.data.status !== 'done' && 'text-danger-text')}>{t.data.due ? fmtDate(t.data.due) : '—'}</td>
                <td className="border-b border-line px-2 py-2 text-text-2">{t.data.depends_on.map((d) => (ws.get(d)?.data as unknown as Task | undefined)?.title).filter(Boolean).join(', ') || '—'}</td>
              </tr>))}
            </tbody>
          </table>
          {tasks.length === 0 && <Empty icon={ListTodo} title="No tasks match" />}
          {sel !== 'mine' && <div className="mt-3 max-w-sm"><QuickAdd onAdd={(title) => addTask('todo', title)} /></div>}
        </div>
      )}
      {current && <TaskDrawer rec={current} onClose={() => setOpenTask(null)} onStatus={setStatus} />}
      {newProject && <ProjectModal onClose={() => setNewProject(false)} onCreated={(id) => { setNewProject(false); setSel(id); }} />}
    </AppFrame>
  );
}

function QuickAdd({ onAdd }: { onAdd: (title: string) => void }) {
  const [v, setV] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onAdd(v); setV(''); }} className="mt-2 flex gap-1">
      <input aria-label="New task title" value={v} onChange={(e) => setV(e.target.value)} placeholder="+ Add a task" className="h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-[13px] outline-none hover:border-line focus:border-brand focus:bg-surface" />
    </form>
  );
}

function ProjectModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const ws = useWorkplace();
  const [name, setName] = useState(''); const [description, setDescription] = useState(''); const [due, setDue] = useState(''); const [colour, setColour] = useState('#0054C7');
  return (
    <Modal title="New project" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={async () => {
      const c = ws.draft<Project>('projects', 'project', { name: name.trim(), description, due: due || undefined, colour, members: [ME.email] });
      if (await ws.save([c], [{ app: 'projects', type: 'projects.project_created', record_id: c.id, summary: `Project "${c.data.name}" created` }])) onCreated(c.id);
    }}>Create project</Button></>}>
      <div className="space-y-3">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description"><TextArea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Due date"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field><Field label="Colour"><Input type="color" value={colour} onChange={(e) => setColour(e.target.value)} className="h-9 p-1" /></Field></div>
      </div>
    </Modal>
  );
}

function TaskDrawer({ rec, onClose, onStatus }: { rec: Rec<Task>; onClose: () => void; onStatus: (t: Rec<Task>, s: TaskStatus) => Promise<void> }) {
  const ws = useWorkplace();
  const t = rec.data;
  const [title, setTitle] = useState(t.title);
  const [desc, setDesc] = useState(t.description ?? '');
  const [sub, setSub] = useState('');
  const [comment, setComment] = useState('');
  const projects = ws.list<Project>('project');
  const others = ws.list<Task>('task', (x) => x.id !== rec.id && x.data.project_id === t.project_id);
  const save = (p: Partial<Task>, summary?: string) => ws.save([ws.patch(rec, p)], summary ? [{ app: 'projects', type: 'projects.task_updated', record_id: rec.id, summary }] : []);
  const source = t.source_record ? ws.get(t.source_record) : undefined;
  const ev = t.event_id ? ws.get(t.event_id) : undefined;
  return (
    <Modal title="Task" wide onClose={() => { if (title !== t.title || desc !== (t.description ?? '')) void save({ title: title.trim() || t.title, description: desc }, `Task "${title}" edited`); onClose(); }}
      footer={<><Button variant="ghost" icon={Trash2} onClick={async () => { if (await ws.save([ws.remove(rec)], [{ app: 'projects', type: 'projects.task_deleted', record_id: rec.id, summary: `Task "${t.title}" deleted` }])) onClose(); }}>Delete task</Button><span className="flex-1" /><Button variant="primary" onClick={() => { void save({ title: title.trim() || t.title, description: desc }, `Task "${title}" edited`); onClose(); }}>Done</Button></>}>
      <div className="grid gap-4 md:grid-cols-[1fr_220px]">
        <div className="space-y-3">
          <Input aria-label="Task title" value={title} onChange={(e) => setTitle(e.target.value)} className="h-10 text-[16px] font-semibold" />
          <Field label="Description"><TextArea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Add details" /></Field>
          <div>
            <div className="mb-1 text-[12px] font-medium text-text-2">Subtasks</div>
            <ul className="space-y-1">{t.subtasks.map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={s.done} aria-label={s.title} onChange={() => void save({ subtasks: t.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) }, `Subtask "${s.title}" ${s.done ? 'reopened' : 'completed'}`)} /><span className={cx('flex-1', s.done && 'text-text-2 line-through')}>{s.title}</span><IconBtn icon={Trash2} label={`Remove ${s.title}`} className="size-6" onClick={() => void save({ subtasks: t.subtasks.filter((x) => x.id !== s.id) })} /></li>))}</ul>
            <form className="mt-1" onSubmit={(e) => { e.preventDefault(); if (sub.trim()) { void save({ subtasks: [...t.subtasks, { id: uuid(), title: sub.trim(), done: false }] }, `Subtask added to "${t.title}"`); setSub(''); } }}><Input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="+ Add subtask" aria-label="New subtask" /></form>
          </div>
          <div>
            <div className="mb-1 text-[12px] font-medium text-text-2">Comments</div>
            <ul className="space-y-2">{t.comments.map((c) => <li key={c.id} className="flex gap-2 text-[13px]"><Avatar email={c.author} size={24} /><div><span className="font-medium">{displayName(c.author)}</span> <span className="text-[11.5px] text-text-2">{new Date(c.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}</span><p>{c.body}</p></div></li>)}</ul>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (comment.trim()) { void save({ comments: [...t.comments, { id: uuid(), author: ME.email, body: comment.trim(), at: new Date().toISOString() }] }, `Comment on "${t.title}"`); setComment(''); } }}>
              <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment (use @name to mention)" aria-label="New comment" /><Button type="submit">Post</Button>
            </form>
          </div>
        </div>
        <div className="space-y-3">
          <Field label="Status"><Select value={t.status} onChange={(e) => void onStatus(rec, e.target.value as TaskStatus)}>{STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></Field>
          <Field label="Priority"><Select value={t.priority} onChange={(e) => void save({ priority: e.target.value as Priority }, `Priority of "${t.title}" set to ${e.target.value}`)}>{(['low', 'medium', 'high', 'urgent'] as Priority[]).map((p) => <option key={p}>{p}</option>)}</Select></Field>
          <Field label="Assignee"><Select value={t.assignee} onChange={(e) => void save({ assignee: e.target.value }, `"${t.title}" assigned to ${displayName(e.target.value)}`)}>{PEOPLE_OPTS.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}</Select></Field>
          <Field label="Due date"><Input type="date" value={t.due ?? ''} onChange={(e) => void save({ due: e.target.value || undefined }, `Due date of "${t.title}" changed`)} /></Field>
          <Field label="Project"><Select value={t.project_id ?? ''} onChange={(e) => void save({ project_id: e.target.value || null, depends_on: [] })}><option value="">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.data.name}</option>)}</Select></Field>
          <Field label="Depends on" hint="Cannot be marked done until these are done.">
            <div className="space-y-1">{others.length === 0 ? <span className="text-[12px] text-text-2">No other tasks in this project.</span> : others.map((o) => (
              <label key={o.id} className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" checked={t.depends_on.includes(o.id)} onChange={() => void save({ depends_on: t.depends_on.includes(o.id) ? t.depends_on.filter((x) => x !== o.id) : [...t.depends_on, o.id] })} /><span className={cx(o.data.status === 'done' && 'line-through text-text-2')}>{o.data.title}</span></label>))}</div>
          </Field>
          {(source || ev) && <div className="rounded-md bg-surface-2 p-2 text-[12px]">Linked: {source && <button className="text-brand-text hover:underline" onClick={() => openApp('mail', source.id)}>email</button>}{source && ev && ', '}{ev && <button className="text-brand-text hover:underline" onClick={() => openApp('calendar', ev.id)}>meeting</button>}</div>}
        </div>
      </div>
    </Modal>
  );
}
