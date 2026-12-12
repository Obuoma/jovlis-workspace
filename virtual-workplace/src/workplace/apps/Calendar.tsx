/** JOVLIS Calendar: day, week and month views, availability, time zones, invitations, recurrence and conflicts. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Clock, FileText, ListTodo, MapPin, Plus, Repeat, Trash2, Users, Video } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useWorkplace } from '../context';
import { AppFrame, Avatar, Field, IconBtn, Input, Modal, RailLabel, Select, TextArea, Toolbar, SaveState, ErrorBar, cx } from '../kit';
import { addDays, displayName, fmtDate, fmtTime, mondayOf, occurrences, partsIn, personByEmail, PEOPLE, TEAM, TIMEZONES, todayIn, WORK_TZ, zoned, ME, type CalEvent, type Email, type Project, type Task } from '../model';
import { conflictsFor, createAgenda, createFollowUps, saveEvent, peopleSuggestions, SAFE_DOMAIN } from '../actions';
import { openApp, useFocus } from '../nav';
import type { Rec } from '../store';

type View = 'day' | 'week' | 'month';
const HOURS = Array.from({ length: 13 }, (_, i) => i + 7); // 07:00 to 19:00
const PX = 48; // px per hour

export function CalendarApp() {
  const ws = useWorkplace();
  const [tz, setTz] = useState(() => localStorage.getItem('jovlis.cal.tz') || WORK_TZ);
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useState(() => todayIn(WORK_TZ));
  const [editing, setEditing] = useState<{ rec?: Rec<CalEvent>; draft: CalEvent } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const focus = useFocus('calendar');
  useEffect(() => { localStorage.setItem('jovlis.cal.tz', tz); }, [tz]);
  useEffect(() => { if (focus) { const e = ws.get(focus) as Rec<CalEvent> | undefined; if (e) { setAnchor(partsIn(e.data.start, tz).date); setOpen(e.id); } } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Evidence that the calendar was checked (scenario step 1): one entry per visible range per session.
  const logged = useRef(new Set<string>());
  const range = useMemo(() => {
    if (view === 'day') return [anchor];
    if (view === 'week') { const m = mondayOf(anchor); return Array.from({ length: 7 }, (_, i) => addDays(m, i)); }
    const first = `${anchor.slice(0, 8)}01`; const m = mondayOf(first);
    return Array.from({ length: 42 }, (_, i) => addDays(m, i));
  }, [view, anchor]);
  useEffect(() => {
    if (ws.status !== 'ready') return;
    const k = `${view}:${range[0]}`;
    if (logged.current.has(k)) return;
    logged.current.add(k);
    void ws.log([{ app: 'calendar', type: 'calendar.viewed', summary: `Viewed calendar (${view}) from ${range[0]}`, payload: { view, from: range[0], to: range[range.length - 1], tz } }]);
  }, [ws, ws.status, view, range, tz]);

  const events = ws.list<CalEvent>('event');
  const from = new Date(zoned(range[0], '00:00', tz)); const to = new Date(zoned(addDays(range[range.length - 1], 1), '00:00', tz));
  const occ = occurrences(events, from, to);
  const step = (n: number) => setAnchor((a) => (view === 'month' ? (() => { const d = new Date(`${a.slice(0, 8)}15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); })() : addDays(a, n * (view === 'week' ? 7 : 1))));
  const newAt = (date: string, hhmm = '10:00') => setEditing({ draft: { title: '', start: zoned(date, hhmm, tz), end: new Date(new Date(zoned(date, hhmm, tz)).getTime() + 30 * 60000).toISOString(), attendees: [ME.email], busy: true, location: 'Video call', colour: '#0054C7' } });
  const title = view === 'month' ? fmtDate(`${anchor.slice(0, 8)}15`, { month: 'long', year: 'numeric' })
    : view === 'week' ? `${fmtDate(range[0], { day: 'numeric', month: 'short' })} to ${fmtDate(range[6], { day: 'numeric', month: 'short', year: 'numeric' })}`
    : fmtDate(anchor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const upcoming = occurrences(events, new Date(), new Date(Date.now() + 14 * 86400000)).slice(0, 6);
  const openRec = open ? (ws.get(open.split('#')[0]) as Rec<CalEvent> | undefined) : undefined;

  return (
    <AppFrame label="JOVLIS Calendar" rail={
      <div className="p-3">
        <Button variant="primary" icon={Plus} className="w-full" onClick={() => newAt(anchor)}>New event</Button>
        <MiniMonth anchor={anchor} onPick={(d) => { setAnchor(d); if (view === 'month') setView('day'); }} />
        <RailLabel>Time zone</RailLabel>
        <Select aria-label="Display time zone" value={tz} onChange={(e) => setTz(e.target.value)}>{TIMEZONES.map((z) => <option key={z} value={z}>{z.replace('_', ' ')}</option>)}</Select>
        <RailLabel>Upcoming</RailLabel>
        <ul className="space-y-1.5">
          {upcoming.length === 0 && <li className="px-1 text-[12.5px] text-text-2">Nothing in the next two weeks.</li>}
          {upcoming.map((o) => (
            <li key={o.id}><button onClick={() => { setAnchor(partsIn(o.start, tz).date); setOpen(o.id); }} className="w-full rounded-md border-l-[3px] bg-surface-2 px-2 py-1.5 text-left hover:bg-hover" style={{ borderColor: o.base.data.colour ?? '#0054C7' }}>
              <div className="truncate text-[12.5px] font-medium">{o.base.data.title}</div>
              <div className="text-[11.5px] text-text-2">{fmtDate(partsIn(o.start, tz).date)} · {fmtTime(o.start, tz)}</div>
            </button></li>
          ))}
        </ul>
      </div>
    }>
      <ErrorBar />
      <Toolbar>
        <Button size="sm" onClick={() => setAnchor(todayIn(tz))}>Today</Button>
        <IconBtn icon={ChevronLeft} label="Previous" onClick={() => step(-1)} />
        <IconBtn icon={ChevronRight} label="Next" onClick={() => step(1)} />
        <h2 className="ml-1 font-display text-[16px] font-semibold">{title}</h2>
        <span className="flex-1" />
        <SaveState />
        <div role="radiogroup" aria-label="Calendar view" className="flex rounded-md border border-line p-0.5">
          {(['day', 'week', 'month'] as View[]).map((v) => <button key={v} role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cx('rounded px-2.5 py-1 text-[12.5px] capitalize', view === v ? 'bg-text font-semibold text-bg' : 'text-text-2 hover:text-text')}>{v}</button>)}
        </div>
        <Button size="sm" variant="primary" icon={Plus} className="md:hidden" onClick={() => newAt(anchor)}>New</Button>
      </Toolbar>
      <div className="scroll-thin min-h-0 flex-1 overflow-auto">
        {view === 'month' ? <MonthGrid days={range} month={anchor.slice(0, 7)} occ={occ} tz={tz} onOpen={setOpen} onDay={(d) => { setAnchor(d); setView('day'); }} />
          : <TimeGrid days={range} occ={occ} tz={tz} onOpen={setOpen} onSlot={newAt} />}
      </div>
      {openRec && <EventDetails rec={openRec} occStart={open!.includes('#') ? occ.find((o) => o.id === open)?.start : undefined} tz={tz} onClose={() => setOpen(null)} onEdit={() => { setEditing({ rec: openRec, draft: openRec.data }); setOpen(null); }} />}
      {editing && <EventEditor initial={editing.draft} rec={editing.rec} tz={tz} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); setOpen(id); }} />}
    </AppFrame>
  );
}

function MiniMonth({ anchor, onPick }: { anchor: string; onPick: (d: string) => void }) {
  const [m, setM] = useState(anchor.slice(0, 7));
  useEffect(() => setM(anchor.slice(0, 7)), [anchor]);
  const start = mondayOf(`${m}-01`);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const today = todayIn(WORK_TZ);
  const shift = (n: number) => { const d = new Date(`${m}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); setM(d.toISOString().slice(0, 7)); };
  return (
    <div className="mt-4">
      <div className="mb-1 flex items-center"><span className="flex-1 text-[13px] font-semibold">{fmtDate(`${m}-15`, { month: 'long', year: 'numeric' })}</span><IconBtn icon={ChevronLeft} label="Previous month" onClick={() => shift(-1)} /><IconBtn icon={ChevronRight} label="Next month" onClick={() => shift(1)} /></div>
      <div className="grid grid-cols-7 text-center text-[11px] text-text-2">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="grid grid-cols-7 text-center text-[12px]">
        {days.map((d) => <button key={d} onClick={() => onPick(d)} aria-label={fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}
          className={cx('m-0.5 grid aspect-square place-items-center rounded-full', d.slice(0, 7) !== m && 'text-muted', d === anchor && 'bg-brand text-white', d === today && d !== anchor && 'font-bold text-brand-text', 'hover:bg-hover')}>{Number(d.slice(8))}</button>)}
      </div>
    </div>
  );
}

type Occ = ReturnType<typeof occurrences<Rec<CalEvent>>>[number];
function TimeGrid({ days, occ, tz, onOpen, onSlot }: { days: string[]; occ: Occ[]; tz: string; onOpen: (id: string) => void; onSlot: (d: string, hhmm: string) => void }) {
  const today = todayIn(tz);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);
  const np = partsIn(now, tz);
  return (
    <div className="min-w-[640px]">
      <div className="sticky top-0 z-10 grid border-b border-line bg-surface" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))` }}>
        <span />
        {days.map((d) => <div key={d} className={cx('px-2 py-2 text-center text-[12.5px]', d === today ? 'font-semibold text-brand-text' : 'text-text-2')}>{fmtDate(d, { weekday: 'short', day: 'numeric' })}</div>)}
      </div>
      <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))` }}>
        <div>{HOURS.map((h) => <div key={h} style={{ height: PX }} className="pr-2 text-right text-[11px] text-text-2">{String(h).padStart(2, '0')}:00</div>)}</div>
        {days.map((d) => {
          const dayOcc = occ.filter((o) => partsIn(o.start, tz).date === d);
          return (
            <div key={d} className="relative border-l border-line">
              {HOURS.map((h) => [0, 30].map((m) => (
                <button key={`${h}:${m}`} aria-label={`New event ${fmtDate(d)} ${String(h).padStart(2, '0')}:${m ? '30' : '00'}`} onClick={() => onSlot(d, `${String(h).padStart(2, '0')}:${m ? '30' : '00'}`)}
                  className={cx('block w-full hover:bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]', m ? 'border-b border-line' : 'border-b border-dashed border-line/60')} style={{ height: PX / 2 }} />
              )))}
              {d === today && np.hour >= 7 && np.hour < 20 && <div aria-hidden className="pointer-events-none absolute inset-x-0 h-0.5 bg-danger" style={{ top: (np.hour - 7 + np.minute / 60) * PX }} />}
              {layout(dayOcc, tz).map(({ o, col, cols }) => {
                const s = partsIn(o.start, tz), e = partsIn(o.end, tz);
                const top = Math.max(0, (s.hour - 7 + s.minute / 60) * PX);
                const endH = e.date !== s.date ? 20 : e.hour + e.minute / 60;
                const h = Math.max(20, (Math.min(endH, 20) - 7) * PX - top);
                const c = o.base.data.colour ?? '#0054C7';
                return (
                  <button key={o.id} onClick={() => onOpen(o.id)} className="absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-1 text-left text-[11.5px] leading-tight shadow-card hover:brightness-95"
                    style={{ top, height: h, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)`, borderColor: c, background: `color-mix(in srgb, ${c} ${o.base.data.busy === false ? 8 : 18}%, var(--surface))` }}>
                    <div className="truncate font-semibold">{o.base.data.title || '(No title)'}</div>
                    <div className="truncate text-text-2">{fmtTime(o.start, tz)} to {fmtTime(o.end, tz)}{o.base.data.recur ? ' · repeats' : ''}</div>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
function layout(list: Occ[], _tz: string) {
  const out: { o: Occ; col: number; cols: number }[] = [];
  let group: { o: Occ; col: number }[] = []; let groupEnd = 0;
  const flush = () => { const cols = Math.max(1, ...group.map((g) => g.col + 1)); group.forEach((g) => out.push({ ...g, cols })); group = []; };
  for (const o of list) {
    const s = new Date(o.start).getTime();
    if (group.length && s >= groupEnd) flush();
    const used = new Set(group.filter((g) => new Date(g.o.end).getTime() > s).map((g) => g.col));
    let col = 0; while (used.has(col)) col++;
    group.push({ o, col }); groupEnd = Math.max(groupEnd, new Date(o.end).getTime());
  }
  flush();
  return out;
}

function MonthGrid({ days, month, occ, tz, onOpen, onDay }: { days: string[]; month: string; occ: Occ[]; tz: string; onOpen: (id: string) => void; onDay: (d: string) => void }) {
  const today = todayIn(tz);
  return (
    <div className="grid min-w-[640px] grid-cols-7">
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="border-b border-line bg-surface px-2 py-1.5 text-[12px] text-text-2">{d}</div>)}
      {days.map((d) => {
        const list = occ.filter((o) => partsIn(o.start, tz).date === d);
        return (
          <div key={d} className={cx('min-h-[104px] border-b border-r border-line p-1', d.slice(0, 7) !== month && 'bg-surface-2/60')}>
            <button onClick={() => onDay(d)} className={cx('mb-0.5 grid size-6 place-items-center rounded-full text-[12px]', d === today ? 'bg-brand text-white' : 'hover:bg-hover')}>{Number(d.slice(8))}</button>
            {list.slice(0, 3).map((o) => (
              <button key={o.id} onClick={() => onOpen(o.id)} className="mb-0.5 flex w-full items-center gap-1 truncate rounded px-1 text-left text-[11.5px] hover:bg-hover">
                <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: o.base.data.colour ?? '#0054C7' }} />{fmtTime(o.start, tz)} {o.base.data.title}
              </button>
            ))}
            {list.length > 3 && <button onClick={() => onDay(d)} className="px-1 text-[11px] text-text-2 hover:underline">+{list.length - 3} more</button>}
          </div>
        );
      })}
    </div>
  );
}

function EventDetails({ rec, occStart, tz, onClose, onEdit }: { rec: Rec<CalEvent>; occStart?: string; tz: string; onClose: () => void; onEdit: () => void }) {
  const ws = useWorkplace();
  const e = rec.data;
  const dur = new Date(e.end).getTime() - new Date(e.start).getTime();
  const start = occStart ?? e.start; const end = new Date(new Date(start).getTime() + dur).toISOString();
  const agenda = ws.list('doc', (d) => (d.data as { event_id?: string }).event_id === rec.id)[0];
  const tasks = ws.list<Task>('task', (t) => t.data.event_id === rec.id);
  const source = e.source_record ? (ws.get(e.source_record) as Rec<Email> | undefined) : undefined;
  const [follow, setFollow] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={e.title || '(No title)'} onClose={onClose} footer={<>
      <Button variant="ghost" icon={Trash2} onClick={async () => { if (await ws.save([ws.remove(rec)], [{ app: 'calendar', type: 'calendar.event_deleted', record_id: rec.id, summary: `Event "${e.title}" deleted` }])) onClose(); }}>Delete</Button>
      <span className="flex-1" />
      <Button onClick={onEdit}>Edit</Button>
    </>}>
      <div className="space-y-3 text-[13.5px]">
        <p className="flex items-center gap-2"><Clock size={15} aria-hidden className="text-text-2" />{fmtDate(partsIn(start, tz).date, { weekday: 'long', day: 'numeric', month: 'long' })}, {fmtTime(start, tz)} to {fmtTime(end, tz)} <span className="text-text-2">({tz.replace('_', ' ')})</span></p>
        {e.recur && <p className="flex items-center gap-2"><Repeat size={15} aria-hidden className="text-text-2" />Repeats {e.recur.freq}, {e.recur.count} times</p>}
        {e.location && <p className="flex items-center gap-2"><MapPin size={15} aria-hidden className="text-text-2" />{e.location}</p>}
        <div>
          <div className="mb-1 flex items-center gap-2 font-medium"><Users size={15} aria-hidden className="text-text-2" />{e.attendees.length} attendee{e.attendees.length === 1 ? '' : 's'}</div>
          <ul className="space-y-1 pl-6">{e.attendees.map((a) => { const p = personByEmail(a); return (
            <li key={a} className="flex items-center gap-2"><Avatar email={a} size={22} /><span className="flex-1">{displayName(a)}{p && p.tz !== WORK_TZ ? <span className="text-text-2"> · {fmtTime(start, p.tz)} their time</span> : null}</span>
              {e.responses?.[a] && <span className={cx('text-[11.5px]', e.responses[a] === 'accepted' ? 'text-success' : 'text-text-2')}>{e.responses[a]}</span>}</li>); })}</ul>
        </div>
        {e.description && <p className="whitespace-pre-wrap text-text-2">{e.description}</p>}
        {source && <p className="rounded-md bg-surface-2 px-3 py-2 text-[12.5px]">Scheduled from email: <button className="font-medium text-brand-text hover:underline" onClick={() => openApp('mail', source.id)}>{source.data.subject}</button></p>}
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Button size="sm" icon={Video} onClick={() => void ws.log([{ app: 'calendar', type: 'calendar.joined', record_id: rec.id, summary: `Joined "${e.title}" (simulated)` }])}>Join (simulated)</Button>
          {agenda ? <Button size="sm" icon={FileText} onClick={() => openApp('documents', agenda.id)}>Open agenda</Button>
            : <Button size="sm" variant="primary" icon={FileText} disabled={busy} onClick={async () => { setBusy(true); const id = await createAgenda(ws, rec); setBusy(false); if (id) openApp('documents', id); }}>Create agenda</Button>}
          <Button size="sm" icon={ListTodo} onClick={() => setFollow(true)}>Create follow-up tasks{tasks.length ? ` (${tasks.length})` : ''}</Button>
        </div>
      </div>
      {follow && <FollowUpModal eventId={rec.id} sourceId={e.source_record ?? null} onClose={() => setFollow(false)} />}
    </Modal>
  );
}

export function FollowUpModal({ eventId, sourceId, onClose, defaultProject }: { eventId?: string | null; sourceId?: string | null; onClose: () => void; defaultProject?: string }) {
  const ws = useWorkplace();
  const projects = ws.list<Project>('project');
  const north = ws.bySeed('va.project.northwind');
  const [project, setProject] = useState(defaultProject ?? north?.id ?? projects[0]?.id ?? '');
  const soon = addDays(todayIn(WORK_TZ), 3);
  const [rows, setRows] = useState([{ title: '', due: soon, assignee: ME.email, priority: 'medium' as Task['priority'] }, { title: '', due: soon, assignee: ME.email, priority: 'medium' as Task['priority'] }]);
  const [err, setErr] = useState<string | null>(null);
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows((r) => r.map((x, n) => (n === i ? { ...x, ...p } : x)));
  return (
    <Modal title="Create follow-up tasks" wide onClose={onClose} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" onClick={async () => {
        if (!project) { setErr('Choose a project.'); return; }
        if (!rows.some((r) => r.title.trim())) { setErr('Give at least one task a title.'); return; }
        if (rows.some((r) => r.title.trim() && !r.due)) { setErr('Every task needs a due date.'); return; }
        if (await createFollowUps(ws, project, rows, { event_id: eventId, source_record: sourceId })) onClose();
      }}>Create tasks</Button>
    </>}>
      <div className="space-y-3">
        <Field label="Project"><Select value={project} onChange={(e) => setProject(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.data.name}</option>)}</Select></Field>
        {rows.map((r, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_140px_160px_110px]">
            <Input aria-label={`Task ${i + 1} title`} placeholder={`Task ${i + 1}`} value={r.title} onChange={(e) => set(i, { title: e.target.value })} />
            <Input aria-label={`Task ${i + 1} due date`} type="date" value={r.due} onChange={(e) => set(i, { due: e.target.value })} />
            <Select aria-label={`Task ${i + 1} assignee`} value={r.assignee} onChange={(e) => set(i, { assignee: e.target.value })}><option value={ME.email}>Me</option>{TEAM.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}</Select>
            <Select aria-label={`Task ${i + 1} priority`} value={r.priority} onChange={(e) => set(i, { priority: e.target.value as Task['priority'] })}>{['low', 'medium', 'high', 'urgent'].map((x) => <option key={x}>{x}</option>)}</Select>
          </div>
        ))}
        <Button size="sm" variant="ghost" icon={Plus} onClick={() => setRows((r) => [...r, { title: '', due: soon, assignee: ME.email, priority: 'medium' }])}>Add another</Button>
        {err && <p role="alert" className="text-[12.5px] text-danger-text">{err}</p>}
      </div>
    </Modal>
  );
}

/** Event editor with conflict detection and attendee time zones. Also used from Mail ("Schedule meeting"). */
export function EventEditor({ initial, rec, tz, onClose, onSaved }: { initial: CalEvent; rec?: Rec<CalEvent>; tz: string; onClose: () => void; onSaved: (id: string) => void }) {
  const ws = useWorkplace();
  const s0 = partsIn(initial.start, tz);
  const [title, setTitle] = useState(initial.title);
  const [date, setDate] = useState(s0.date);
  const [time, setTime] = useState(`${String(s0.hour).padStart(2, '0')}:${String(s0.minute).padStart(2, '0')}`);
  const [mins, setMins] = useState(Math.round((new Date(initial.end).getTime() - new Date(initial.start).getTime()) / 60000));
  const [zone, setZone] = useState(tz);
  const [attendees, setAttendees] = useState<string[]>(initial.attendees);
  const [guest, setGuest] = useState('');
  const [location, setLocation] = useState(initial.location ?? '');
  const [description, setDescription] = useState(initial.description ?? '');
  const [busy, setBusy] = useState(initial.busy ?? true);
  const [recur, setRecur] = useState<'none' | 'daily' | 'weekly'>(initial.recur?.freq ?? 'none');
  const [count, setCount] = useState(initial.recur?.count ?? 4);
  const [err, setErr] = useState<string | null>(null);
  const start = zoned(date, time, zone);
  const end = new Date(new Date(start).getTime() + mins * 60000).toISOString();
  const clashes = busy ? conflictsFor(ws, start, end, rec?.id) : [];
  const sugg = peopleSuggestions(ws).filter((p) => !attendees.includes(p.email) && guest && (p.name + p.email).toLowerCase().includes(guest.toLowerCase())).slice(0, 5);
  const addGuest = (e: string) => { const v = e.trim(); if (!v) return; if (!SAFE_DOMAIN.test(v)) { setErr('Guests must use fictional .example addresses. Nothing is sent outside the Lab.'); return; } setErr(null); setAttendees((a) => (a.includes(v) ? a : [...a, v])); setGuest(''); };
  const save = async () => {
    if (!title.trim()) { setErr('Give the event a title.'); return; }
    if (mins < 5 || mins > 24 * 60) { setErr('Duration must be between 5 minutes and 24 hours.'); return; }
    const data: CalEvent = { ...initial, title: title.trim(), start, end, attendees, location, description, busy, recur: recur === 'none' ? null : { freq: recur, count: Math.min(Math.max(count, 2), 52) } };
    const id = await saveEvent(ws, data, rec);
    if (id) onSaved(id); else setErr(ws.error?.message ?? 'Could not save.');
  };
  return (
    <Modal title={rec ? 'Edit event' : 'New event'} wide onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>{rec ? 'Save changes' : attendees.some((a) => a !== ME.email) ? 'Save and send invitations' : 'Save'}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Northwind partnership discussion" /></Field></div>
        <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Start"><Input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
          <Field label="Duration (minutes)"><Input type="number" min={5} step={5} value={mins} onChange={(e) => setMins(Number(e.target.value))} /></Field>
        </div>
        <Field label="Time zone" hint={`Ends ${fmtTime(end, zone)}. In Lagos: ${fmtTime(start, WORK_TZ)} to ${fmtTime(end, WORK_TZ)}.`}><Select value={zone} onChange={(e) => setZone(e.target.value)}>{TIMEZONES.map((z) => <option key={z} value={z}>{z.replace('_', ' ')}</option>)}</Select></Field>
        <Field label="Repeats"><div className="flex gap-2"><Select value={recur} onChange={(e) => setRecur(e.target.value as typeof recur)}><option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option></Select>{recur !== 'none' && <Input aria-label="Number of occurrences" type="number" min={2} max={52} value={count} onChange={(e) => setCount(Number(e.target.value))} className="w-20" />}</div></Field>
        <div className="sm:col-span-2">
          <Field label="Guests" hint="Fictional people only. Invitations stay inside the Lab.">
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-line bg-surface p-1.5">
              {attendees.map((a) => <span key={a} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-0.5 pl-0.5 pr-2 text-[12px]"><Avatar email={a} size={18} />{displayName(a)}<button aria-label={`Remove ${displayName(a)}`} onClick={() => setAttendees((x) => x.filter((y) => y !== a))} className="ml-0.5 text-text-2 hover:text-text">×</button></span>)}
              <input aria-label="Add guest" value={guest} onChange={(e) => setGuest(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addGuest(guest); } }} placeholder="Add name or email" className="min-w-[140px] flex-1 bg-transparent px-1 text-[13px] outline-none" />
            </div>
          </Field>
          {sugg.length > 0 && <ul className="mt-1 rounded-md border border-line bg-surface shadow-pop">{sugg.map((p) => <li key={p.email}><button onClick={() => addGuest(p.email)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-[13px] hover:bg-hover"><Avatar email={p.email} name={p.name} size={20} />{p.name}<span className="text-text-2">{p.email}</span></button></li>)}</ul>}
          {attendees.filter((a) => personByEmail(a) && personByEmail(a)!.tz !== zone).map((a) => <p key={a} className="mt-1 text-[12px] text-text-2">{displayName(a)} ({personByEmail(a)!.tz.replace('_', ' ')}): {fmtTime(start, personByEmail(a)!.tz)} to {fmtTime(end, personByEmail(a)!.tz)} their time.</p>)}
        </div>
        <Field label="Location"><Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Video call, Boardroom…" /></Field>
        <Field label="Show as"><Select value={busy ? 'busy' : 'free'} onChange={(e) => setBusy(e.target.value === 'busy')}><option value="busy">Busy</option><option value="free">Free</option></Select></Field>
        <div className="sm:col-span-2"><Field label="Description"><TextArea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field></div>
      </div>
      {clashes.length > 0 && (
        <div role="alert" className="mt-3 rounded-md border border-[color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] px-3 py-2 text-[13px]">
          <div className="flex items-center gap-1.5 font-semibold text-danger-text"><AlertTriangle size={14} aria-hidden />Conflicts with {clashes.length} event{clashes.length === 1 ? '' : 's'}</div>
          <ul className="mt-1 list-disc pl-5">{clashes.map((c) => <li key={c.ev.id + c.start}>{c.ev.data.title}: {fmtTime(c.start, zone)} to {fmtTime(c.end, zone)}</li>)}</ul>
        </div>
      )}
      {err && <p role="alert" className="mt-3 text-[12.5px] text-danger-text">{err}</p>}
    </Modal>
  );
}

export const calendarIcon = CalendarDays;
export const ALL_PEOPLE = PEOPLE;
