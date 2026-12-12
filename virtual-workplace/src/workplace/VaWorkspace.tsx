/**
 * Virtual Assistance: Executive Workspace. An executive-productivity home built from the student's real
 * workplace records (no invented numbers): inbox, today's calendar, assigned tasks, upcoming meetings,
 * recent documents, client requests, project deadlines and executive instructions, plus the live assignment.
 */
import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, CheckCircle2, Circle, FileText, FolderKanban, Inbox, Lightbulb, ListTodo, Mail, RotateCcw, Sparkles, Star, Briefcase } from 'lucide-react';
import { Button } from '../design-system/components/ui';
import { useWorkplace } from './context';
import { Avatar, cx } from './kit';
import { addDays, fmtDate, fmtTime, fmtWhen, htmlToText, ME, occurrences, partsIn, personByEmail, todayIn, WORK_TZ, zoned, type CalEvent, type Doc, type Email, type Project, type Task } from './model';
import { SCENARIO } from './scenario';
import { openApp } from './nav';
import type { ScenarioResult } from './store';

export function useScenario() {
  const ws = useWorkplace();
  const [res, setRes] = useState<ScenarioResult | null>(null);
  const rev = ws.snapshot();
  useEffect(() => {
    if (ws.status !== 'ready') return;
    let live = true;
    const t = setTimeout(() => { void ws.backend.scenarioCheck().then((r) => { if (live && r.ok) setRes(r); }); }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [ws, rev, ws.status]);
  return res;
}

function greeting() { const h = partsIn(new Date(), WORK_TZ).hour; return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

export function VaWorkspace({ studentName }: { studentName?: string | null }) {
  const ws = useWorkplace();
  const scenario = useScenario();
  const [confirmReset, setConfirmReset] = useState(false);
  if (ws.status === 'loading') return <div className="mx-auto max-w-6xl animate-pulse space-y-4" aria-busy="true" aria-label="Loading your workspace"><div className="h-40 rounded-2xl bg-surface-2" /><div className="grid gap-4 md:grid-cols-3"><div className="h-64 rounded-xl bg-surface-2" /><div className="h-64 rounded-xl bg-surface-2" /><div className="h-64 rounded-xl bg-surface-2" /></div></div>;
  if (ws.status === 'error') return <div role="alert" className="mx-auto max-w-xl rounded-xl border border-line bg-surface p-6"><h2 className="font-semibold">Your workspace could not be loaded</h2><p className="mt-1 text-[13.5px] text-text-2">{ws.error?.message}</p><Button className="mt-3" onClick={() => void ws.load()}>Try again</Button></div>;

  const today = todayIn(WORK_TZ);
  const emails = ws.list<Email>('email');
  const inbox = emails.filter((e) => e.data.folder === 'inbox').sort((a, b) => b.data.at.localeCompare(a.data.at));
  const unread = inbox.filter((e) => !e.data.read);
  const events = ws.list<CalEvent>('event');
  const todays = occurrences(events, new Date(zoned(today, '00:00', WORK_TZ)), new Date(zoned(addDays(today, 1), '00:00', WORK_TZ)));
  const upcoming = occurrences(events, new Date(), new Date(Date.now() + 10 * 86400000)).filter((o) => o.base.data.attendees.length > 1).slice(0, 5);
  const tasks = ws.list<Task>('task');
  const mine = tasks.filter((t) => t.data.assignee === ME.email && t.data.status !== 'done').sort((a, b) => (a.data.due ?? '9').localeCompare(b.data.due ?? '9'));
  const dueToday = mine.filter((t) => t.data.due && t.data.due <= today).length;
  const docs = ws.list<Doc>('doc').sort((a, b) => (b.data.opened_at ?? b.updated_at).localeCompare(a.data.opened_at ?? a.updated_at)).slice(0, 5);
  const projects = ws.list<Project>('project');
  const deadlines = tasks.filter((t) => t.data.status !== 'done' && t.data.due && t.data.due <= addDays(today, 7)).sort((a, b) => a.data.due!.localeCompare(b.data.due!)).slice(0, 6);
  const clientReq = inbox.filter((e) => { const p = personByEmail(e.data.from.email); return p && !p.internal; }).slice(0, 4);
  const execInstr = inbox.filter((e) => e.data.from.email.startsWith('amara.okafor')).slice(0, 3);
  const passed = scenario?.checks.filter((c) => c.passed).length ?? 0;
  const total = scenario?.checks.length ?? SCENARIO.steps.length;
  const next = scenario?.checks.find((c) => !c.passed);
  const name = (studentName ?? '').split(' ')[0];

  return (
    <div className="mx-auto max-w-[1280px] space-y-5">
      <section className="relative overflow-hidden rounded-2xl bg-[#081426] p-6 text-white md:p-8">
        <div aria-hidden className="absolute -right-24 -top-24 size-80 rounded-full opacity-40 blur-3xl" style={{ background: 'radial-gradient(circle, #38BDF8, transparent 65%)' }} />
        <div aria-hidden className="absolute -bottom-32 right-40 size-72 rounded-full opacity-30 blur-3xl" style={{ background: 'radial-gradient(circle, #7C3AED, transparent 65%)' }} />
        <div className="relative grid gap-6 lg:grid-cols-[1fr_auto]">
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-sky-300">Executive Workspace · Kestrel &amp; Vine Holdings</div>
            <h2 className="mt-1 font-display text-[30px] font-semibold leading-tight">{greeting()}{name ? `, ${name}` : ''}.</h2>
            <p className="mt-1 max-w-xl text-[14.5px] text-white/75">You are Executive Assistant to Amara Okafor, Managing Director. {unread.length ? `${unread.length} unread message${unread.length === 1 ? '' : 's'} and ` : ''}{todays.length} event{todays.length === 1 ? '' : 's'} today.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="primary" icon={Mail} onClick={() => openApp('mail')}>Open inbox</Button>
              <Button icon={CalendarDays} onClick={() => openApp('calendar')} className="border-white/20 bg-white/10 text-white hover:bg-white/20">Calendar</Button>
              <Button icon={ListTodo} onClick={() => openApp('projects')} className="border-white/20 bg-white/10 text-white hover:bg-white/20">My tasks</Button>
            </div>
          </div>
          <dl className="grid grid-cols-4 gap-2 self-end text-center">
            {[['Unread', unread.length, Inbox], ['Today', todays.length, CalendarDays], ['My tasks', mine.length, ListTodo], ['Due now', dueToday, Star]].map(([l, v, I]) => {
              const Icon = I as typeof Inbox;
              return <div key={l as string} className="rounded-xl bg-white/10 px-3 py-3 backdrop-blur"><Icon size={16} aria-hidden className="mx-auto mb-1 text-sky-300" /><dd className="font-display text-[24px] font-semibold leading-none">{v as number}</dd><dt className="mt-1 text-[11.5px] text-white/70">{l as string}</dt></div>;
            })}
          </dl>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid gap-5 md:grid-cols-2">
          <Panel title="Inbox" icon={Inbox} count={unread.length} onMore={() => openApp('mail')} more="View all email">
            <ul className="divide-y divide-line">{inbox.slice(0, 5).map((e) => (
              <li key={e.id}><button onClick={() => openApp('mail', e.id)} className="flex w-full gap-3 py-2.5 text-left hover:bg-hover">
                <Avatar email={e.data.from.email} size={30} />
                <span className="min-w-0 flex-1"><span className="flex gap-2"><span className={cx('flex-1 truncate text-[13px]', !e.data.read && 'font-semibold')}>{e.data.from.name}</span><span className="text-[11.5px] text-text-2">{fmtWhen(e.data.at)}</span></span>
                  <span className="block truncate text-[12.5px] text-text-2">{e.data.subject}</span></span>
                {!e.data.read && <span className="mt-2 size-2 rounded-full bg-brand" aria-label="Unread" />}
              </button></li>))}</ul>
          </Panel>
          <Panel title="Today's calendar" icon={CalendarDays} count={todays.length} onMore={() => openApp('calendar')} more="View full calendar">
            {todays.length === 0 ? <p className="py-3 text-[13px] text-text-2">Nothing scheduled today.</p> : (
              <ol className="space-y-2">{todays.map((o) => (
                <li key={o.id}><button onClick={() => openApp('calendar', o.base.id)} className="flex w-full gap-3 rounded-lg border-l-[3px] bg-surface-2 px-3 py-2 text-left hover:bg-hover" style={{ borderColor: o.base.data.colour ?? '#0054C7' }}>
                  <span className="w-12 shrink-0 text-[12px] font-semibold tabular-nums">{fmtTime(o.start, WORK_TZ)}</span>
                  <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{o.base.data.title}</span><span className="block truncate text-[12px] text-text-2">{o.base.data.location}</span></span>
                </button></li>))}</ol>
            )}
          </Panel>
          <Panel title="Assigned tasks" icon={ListTodo} count={mine.length} onMore={() => openApp('projects')} more="View all tasks">
            <ul className="space-y-1">{mine.slice(0, 6).map((t) => (
              <li key={t.id} className="flex items-center gap-2 text-[13px]">
                <button aria-label={`Mark "${t.data.title}" done`} onClick={() => { const blocked = t.data.depends_on.some((d) => (ws.get(d)?.data as unknown as Task | undefined)?.status !== 'done'); if (blocked) { openApp('projects', t.id); return; } void ws.save([ws.patch(t, { status: 'done' })], [{ app: 'projects', type: 'projects.task_completed', record_id: t.id, summary: `"${t.data.title}" completed` }]); }} className="text-text-2 hover:text-success"><Circle size={16} aria-hidden /></button>
                <button onClick={() => openApp('projects', t.id)} className="min-w-0 flex-1 truncate text-left hover:underline">{t.data.title}</button>
                {t.data.due && <span className={cx('shrink-0 text-[11.5px]', t.data.due < today ? 'font-semibold text-danger-text' : t.data.due === today ? 'text-warning' : 'text-text-2')}>{t.data.due === today ? 'Today' : fmtDate(t.data.due, { day: 'numeric', month: 'short' })}</span>}
              </li>))}</ul>
          </Panel>
          <Panel title="Upcoming meetings" icon={Briefcase} count={upcoming.length} onMore={() => openApp('calendar')} more="Open calendar">
            {upcoming.length === 0 ? <p className="py-3 text-[13px] text-text-2">No meetings in the next ten days.</p> : (
              <ul className="space-y-2">{upcoming.map((o) => (
                <li key={o.id}><button onClick={() => openApp('calendar', o.base.id)} className="w-full text-left hover:underline"><div className="text-[13px] font-medium">{o.base.data.title}</div><div className="flex items-center gap-1 text-[12px] text-text-2">{fmtDate(partsIn(o.start, WORK_TZ).date)} · {fmtTime(o.start, WORK_TZ)}<span className="ml-1 flex -space-x-1">{o.base.data.attendees.slice(0, 4).map((a) => <Avatar key={a} email={a} size={18} />)}</span></div></button></li>))}</ul>
            )}
          </Panel>
          <Panel title="Recent documents" icon={FileText} onMore={() => openApp('drive')} more="Open Drive">
            <ul className="space-y-1.5">{docs.map((d) => <li key={d.id}><button onClick={() => openApp('documents', d.id)} className="flex w-full items-center gap-2 text-left text-[13px] hover:underline"><FileText size={14} aria-hidden className="text-brand-text" /><span className="flex-1 truncate">{d.data.title}</span><span className="text-[11.5px] text-text-2">{fmtWhen(d.updated_at)}</span></button></li>)}</ul>
          </Panel>
          <Panel title="Project deadlines" icon={FolderKanban} onMore={() => openApp('projects')} more="Open Projects">
            {deadlines.length === 0 ? <p className="py-3 text-[13px] text-text-2">No deadlines in the next week.</p> : (
              <ul className="space-y-1.5">{deadlines.map((t) => { const p = projects.find((x) => x.id === t.data.project_id); return (
                <li key={t.id} className="flex items-center gap-2 text-[13px]"><span aria-hidden className="size-2 rounded-full" style={{ background: p?.data.colour ?? '#64748B' }} /><button onClick={() => openApp('projects', t.id)} className="min-w-0 flex-1 truncate text-left hover:underline">{t.data.title}</button><span className={cx('text-[11.5px]', t.data.due! < today ? 'font-semibold text-danger-text' : 'text-text-2')}>{fmtDate(t.data.due!, { day: 'numeric', month: 'short' })}</span></li>); })}</ul>
            )}
          </Panel>
          <Panel title="Client requests" icon={Mail} count={clientReq.length} onMore={() => openApp('mail')} more="Open inbox">
            {clientReq.length === 0 ? <p className="py-3 text-[13px] text-text-2">No open client emails.</p> : <ul className="space-y-2">{clientReq.map((e) => <li key={e.id}><button onClick={() => openApp('mail', e.id)} className="w-full text-left"><div className="truncate text-[13px] font-medium hover:underline">{e.data.subject}</div><div className="truncate text-[12px] text-text-2">{e.data.from.name}, {personByEmail(e.data.from.email)?.org}</div></button></li>)}</ul>}
          </Panel>
          <Panel title="Executive instructions" icon={Star} onMore={() => openApp('mail')} more="Open inbox">
            {execInstr.length === 0 ? <p className="py-3 text-[13px] text-text-2">No instructions from Amara right now.</p> : <ul className="space-y-2">{execInstr.map((e) => <li key={e.id}><button onClick={() => openApp('mail', e.id)} className="w-full text-left"><div className="truncate text-[13px] font-medium hover:underline">{e.data.subject}</div><div className="line-clamp-2 text-[12px] text-text-2">{htmlToText(e.data.body).slice(0, 140)}</div></button></li>)}</ul>}
          </Panel>
        </div>

        <aside className="space-y-5">
          <section aria-labelledby="assign-h" className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <div className="mb-1 flex items-center gap-2"><Sparkles size={16} aria-hidden className="text-[var(--gold)]" /><h3 id="assign-h" className="flex-1 text-[14px] font-semibold">Workplace assignment</h3><span className="text-[12px] text-text-2">{passed}/{total}</span></div>
            <p className="text-[13px] font-medium">{SCENARIO.title}</p>
            <p className="mt-1 text-[12.5px] text-text-2">{SCENARIO.brief}</p>
            <div className="my-3 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={passed} aria-label="Assignment progress"><div className="h-full rounded-full bg-brand-green transition-all" style={{ width: `${(passed / total) * 100}%` }} /></div>
            <ol className="space-y-2">{SCENARIO.steps.map((s) => {
              const c = scenario?.checks.find((x) => x.key === s.key); const done = !!c?.passed;
              return (
                <li key={s.key} className="flex gap-2 text-[12.5px]">
                  {done ? <CheckCircle2 size={16} aria-label="Done" className="mt-0.5 shrink-0 text-success" /> : <Circle size={16} aria-label="Not done yet" className="mt-0.5 shrink-0 text-text-2" />}
                  <span className={cx('flex-1', done && 'text-text-2')}>{s.label}{c?.observed !== undefined && !done ? ` (${c.observed} so far)` : ''}</span>
                </li>);
            })}</ol>
            {next && <p className="mt-3 flex gap-2 rounded-lg bg-[color-mix(in_srgb,var(--gold)_12%,transparent)] p-2.5 text-[12.5px]"><Lightbulb size={15} aria-hidden className="mt-0.5 shrink-0 text-gold-text" /><span><strong>Hint:</strong> {SCENARIO.hints[next.key]}</span></p>}
            {scenario && passed === total && <p className="mt-3 rounded-lg bg-[color-mix(in_srgb,var(--success)_12%,transparent)] p-2.5 text-[12.5px] font-medium text-success">All checks passed. The evidence is recorded in your activity history.</p>}
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="primary" icon={ArrowRight} onClick={() => openApp('mail', ws.bySeed('va.mail.request')?.id)}>Open the request</Button>
              {confirmReset ? <>
                <Button size="sm" variant="danger" onClick={async () => { setConfirmReset(false); await ws.reset(); }}>Yes, reset everything</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>Keep my work</Button>
              </> : <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setConfirmReset(true)}>Reset</Button>}
            </div>
            {confirmReset && <p role="alert" className="mt-2 text-[12px] text-danger-text">This returns every Kestrel &amp; Vine record to the start and clears the assignment. Your activity history is kept.</p>}
            <p className="mt-2 text-[11px] text-text-2">Checked {ws.backend.kind === 'supabase' ? 'on the server from your saved records' : 'in this browser (offline demonstration)'}.</p>
          </section>
          <section className="rounded-xl border border-line bg-surface p-4">
            <h3 className="mb-2 text-[14px] font-semibold">Recent activity</h3>
            {ws.activity.length === 0 ? <p className="text-[12.5px] text-text-2">Your actions in the applications appear here.</p> : (
              <ol className="space-y-2">{ws.activity.slice(0, 8).map((a) => <li key={String(a.id)} className="text-[12.5px]"><div>{a.summary ?? a.type}</div><div className="text-[11px] text-text-2">{a.app} · {fmtWhen(a.at)}</div></li>)}</ol>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Panel({ title, icon: I, count, children, onMore, more }: { title: string; icon: typeof Inbox; count?: number; children: React.ReactNode; onMore?: () => void; more?: string }) {
  return (
    <section aria-label={title} className="flex flex-col rounded-xl border border-line bg-surface p-4 shadow-card">
      <header className="mb-2 flex items-center gap-2"><span className="grid size-7 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--ws)_18%,transparent)]"><I size={15} aria-hidden /></span><h3 className="flex-1 text-[14px] font-semibold">{title}</h3>{count !== undefined && count > 0 && <span className="rounded-full bg-surface-2 px-2 text-[12px] font-semibold">{count}</span>}</header>
      <div className="flex-1">{children}</div>
      {onMore && <button onClick={onMore} className="mt-3 inline-flex items-center gap-1 self-start text-[12.5px] font-medium text-brand-text hover:underline">{more}<ArrowRight size={13} aria-hidden /></button>}
    </section>
  );
}
