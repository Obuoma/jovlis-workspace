import { ArrowRight, FlaskConical, Lock, PlayCircle } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { Curriculum, CurriculumLesson, Dashboard } from '../../lab/api';
import { Button, Meter, PageHeader, PhotoSlot, Section, StatusTag, cx } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, useLabCall } from './common';
import { CurriculumTree } from './LearningPath';
import { APPS, PROGRAMMES, appByKey, programme as prog, type Programme, type ProgrammeCode } from '../registry';
import { levelName } from '../../lab/curriculum';

/** My Programmes: the five workspaces, enrolled ones first. */
export function ProgrammesIndex({ go }: { go: (to: string) => void }) {
  const api = useLab();
  const [s, reload] = useLabCall<Dashboard>(() => api.dashboard(), [api]);
  if (s.state === 'loading') return <Skeleton lines={6} />;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const mine = new Set(s.data.entitlements.map((e) => e.programme));
  const order = [...PROGRAMMES].sort((a, b) => Number(mine.has(b.code)) - Number(mine.has(a.code)));
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="My Programmes" title="Five professional workspaces"
        description="Each programme has its own workspace, tools and projects. Your plan decides which ones are open and up to which level." />
      <ul className="grid gap-6 md:grid-cols-2">
        {order.map((p) => {
          const pr = s.data.progress.find((x) => x.programme === p.code);
          const enrolled = mine.has(p.code);
          return (
            <li key={p.code}>
              <button onClick={() => go(`/programmes/${p.code}`)} className="group block w-full text-left">
                <div className="relative overflow-hidden rounded-2xl border border-line bg-surface transition-shadow group-hover:shadow-pop">
                  <Motif p={p} className="h-36" />
                  <div className="p-6">
                    <div className="text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: `var(${p.accentTextVar})` }}>{p.name}</div>
                    <div className="mt-1 font-display text-[22px] font-semibold tracking-tight">{p.workspace}</div>
                    <p className="mt-1.5 text-[14px] text-text-2">{p.tagline}</p>
                    <div className="mt-5">
                      {enrolled && pr ? (
                        <div className="flex items-center gap-3"><Meter value={(pr.completed / Math.max(1, pr.total)) * 100} label={`${p.name} progress`} />
                          <span className="shrink-0 text-[12px] tabular-nums text-text-2">{pr.completed}/{pr.total} lessons to Level {pr.level}</span></div>
                      ) : <span className="inline-flex items-center gap-1.5 text-[13px] text-text-2"><Lock size={13} aria-hidden />Not in your plan</span>}
                    </div>
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One programme's workspace dashboard. Figures come from the student's own records. */
export function ProgrammeDashboard({ code, go }: { code: ProgrammeCode; go: (to: string) => void }) {
  const api = useLab();
  const p = prog(code);
  const [c, reloadC] = useLabCall<Curriculum>(() => api.curriculum(code), [api, code]);
  const [d] = useLabCall<Dashboard>(() => api.dashboard(), [api]);
  if (c.state === 'loading') return <Skeleton lines={8} />;
  if (c.state === 'error') return <ErrorNotice error={c.error} onRetry={reloadC} />;
  const cur = c.data;
  const lessons = cur.levels.flatMap((l) => l.modules.flatMap((m) => m.lessons));
  const next = lessons.find((l) => l.state === 'available');
  const inReach = lessons.filter((l) => l.level <= Math.max(1, cur.max_level));
  const done = inReach.filter((l) => l.state === 'completed').length;
  const tools = toolUsage(lessons);
  const exercises = d.state === 'ready' ? d.data.exercises.filter((e) => lessons.some((l) => l.lesson_id === e.lesson_id)) : [];
  return (
    <div className="mx-auto max-w-6xl">
      <Hero p={p} cur={cur} done={done} total={inReach.length} next={next} go={go} />

      <div className="grid gap-x-12 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <Section title="Level journey">
            <ol className="grid grid-cols-5 gap-2">
              {cur.levels.map((lv) => {
                const ls = lv.modules.flatMap((m) => m.lessons);
                const dn = ls.filter((l) => l.state === 'completed').length;
                return (
                  <li key={lv.level} className={cx('rounded-xl border p-3', lv.unlocked ? 'border-line bg-surface' : 'border-dashed border-line bg-transparent')}>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-text-2">Level {lv.level}</div>
                    <div className="mt-0.5 truncate text-[13px] font-medium">{lv.name}</div>
                    <div className="mt-3">{lv.unlocked ? <Meter size="sm" value={(dn / Math.max(1, ls.length)) * 100} label={`Level ${lv.level} progress`} /> : <Lock size={13} aria-label="Locked" className="text-muted" />}</div>
                  </li>
                );
              })}
            </ol>
          </Section>

          <Section title="Curriculum" action={<Button size="sm" variant="ghost" onClick={() => go(`/learning/${code}`)}>Open Learning Path <ArrowRight size={14} aria-hidden /></Button>}>
            <CurriculumTree code={code} api={api} go={go} compact />
          </Section>
        </div>

        <aside>
          <Section title="Professional tools">
            <ul className="space-y-1">
              {tools.slice(0, 7).map(({ key, count }) => {
                const app = appByKey(key);
                const Icon = app?.icon ?? FlaskConical;
                return (
                  <li key={key} className="flex items-center gap-3 rounded-lg px-1 py-2">
                    <span className="grid size-9 place-items-center rounded-lg bg-surface-2"><Icon size={17} aria-hidden style={{ color: `var(${p.accentTextVar})` }} /></span>
                    <span className="min-w-0 flex-1"><span className="block text-[14px] font-medium">{app?.name ?? key}</span><span className="block text-[12px] text-text-2">Used in {count} lessons</span></span>
                    <StatusTag status={app && app.status !== 'planned' ? 'live' : 'planned'} />
                  </li>
                );
              })}
            </ul>
          </Section>

          <Section title="Practical applications">
            {exercises.length === 0 ? <p className="text-[14px] text-text-2">Simulation Lab exercises for this programme appear here as they are published.</p> : (
              <ul className="space-y-3">
                {exercises.map((e) => (
                  <li key={e.key} className="rounded-xl border border-line p-4">
                    <div className="text-[14px] font-medium">{e.title}</div>
                    <div className="mt-3">{e.decision.allowed
                      ? <Button size="sm" variant="go" icon={FlaskConical} onClick={() => go(`/lab/practice/${e.key}`)}>Practise in Simulation Lab</Button>
                      : <span className="text-[12px] text-text-2">{e.decision.message}</span>}</div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Level projects">
            <ul className="space-y-3">
              {cur.levels.map((lv) => (
                <li key={lv.level} className="flex gap-3">
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold">{lv.level}</span>
                  <span className="text-[14px]">{lv.project ?? <span className="text-text-2">Project brief published with Level {lv.level}</span>}</span>
                </li>
              ))}
            </ul>
          </Section>
        </aside>
      </div>
    </div>
  );
}

function toolUsage(lessons: CurriculumLesson[]) {
  const m = new Map<string, number>();
  for (const l of lessons) if (l.application) m.set(l.application, (m.get(l.application) ?? 0) + 1);
  return [...m.entries()].map(([key, count]) => ({ key, count })).filter((x) => APPS.some((a) => a.key === x.key) || x.count > 0).sort((a, b) => b.count - a.count);
}

function Hero({ p, cur, done, total, next, go }: { p: Programme; cur: Curriculum; done: number; total: number; next?: CurriculumLesson; go: (to: string) => void }) {
  const dark = p.motif === 'signal' || p.motif === 'blueprint';
  return (
    <section className={cx('relative mb-12 grid overflow-hidden rounded-3xl border lg:grid-cols-[1.1fr_1fr]', dark ? 'border-transparent bg-navy text-white' : 'border-line bg-surface')}>
      <Motif p={p} className="absolute inset-0 opacity-70" />
      <div className="relative p-8 md:p-10">
        <div className="text-[12px] font-semibold uppercase tracking-[0.14em]" style={{ color: dark ? `var(${p.accentVar})` : `var(${p.accentTextVar})` }}>{p.name}</div>
        <h1 className="mt-2 font-display text-[34px] font-semibold leading-tight tracking-tight md:text-[40px]">{p.workspace}</h1>
        <p className={cx('mt-3 max-w-md text-[15px] leading-relaxed', dark ? 'text-white/75' : 'text-text-2')}>{p.tagline}</p>
        {cur.enrolled ? (
          <>
            <div className={cx('mt-7 text-[13px]', dark ? 'text-white/70' : 'text-text-2')}>Level {Math.max(1, cur.max_level)} · {levelName(Math.max(1, cur.max_level))} access</div>
            <div className="mt-2 flex max-w-sm items-center gap-3"><Meter value={(done / Math.max(1, total)) * 100} label={`${p.name} progress`} /><span className="shrink-0 text-[13px] tabular-nums">{done}/{total}</span></div>
            {next && (
              <div className="mt-7">
                <div className={cx('text-[12px] uppercase tracking-wide', dark ? 'text-white/60' : 'text-text-2')}>Next lesson</div>
                <div className="mt-1 max-w-md text-[16px] font-medium">{next.module}.{next.position} {next.title}</div>
                <div className="mt-4"><Button variant="go" size="lg" icon={PlayCircle} onClick={() => go(`/lectures/${next.lesson_id}/view`)}>Continue learning</Button></div>
              </div>
            )}
          </>
        ) : (
          <p className={cx('mt-7 inline-flex items-center gap-2 text-[14px]', dark ? 'text-white/80' : 'text-text-2')}><Lock size={15} aria-hidden />Not in your plan. Browse the curriculum below.</p>
        )}
      </div>
      <div className="relative p-6 md:p-8"><PhotoSlot brief={p.photo} ratio="4 / 3" tone={dark ? 'navy' : 'light'} className="h-full w-full" /></div>
    </section>
  );
}

/** Each workspace's own graphic signature, drawn in SVG (no stock gradients). */
export function Motif({ p, className }: { p: Programme; className?: string }) {
  const a = `var(${p.accentVar})`;
  const common = { 'aria-hidden': true, className, preserveAspectRatio: 'xMidYMid slice', viewBox: '0 0 600 300' } as const;
  switch (p.motif) {
    case 'ledger': // Executive Workspace: planner rules and a margin line
      return <svg {...common}><g stroke="currentColor" strokeOpacity="0.07">{Array.from({ length: 14 }, (_, i) => <line key={i} x1="0" x2="600" y1={22 + i * 22} y2={22 + i * 22} />)}</g><line x1="460" x2="460" y1="0" y2="300" stroke={a} strokeOpacity="0.5" /><rect x="480" y="40" width="90" height="10" rx="5" fill={a} fillOpacity="0.35" /><rect x="480" y="62" width="60" height="10" rx="5" fill="#FFC400" fillOpacity="0.4" /></svg>;
    case 'signal': // Revenue Command Centre: rising signal bars
      return <svg {...common}>{Array.from({ length: 22 }, (_, i) => <rect key={i} x={330 + i * 12} y={300 - (30 + ((i * 37) % 120) + i * 5)} width="6" height={30 + ((i * 37) % 120) + i * 5} rx="3" fill={a} fillOpacity={0.12 + (i / 22) * 0.35} />)}</svg>;
    case 'canvas': // Growth Studio: overlapping colour blocks
      return <svg {...common}><rect x="420" y="20" width="120" height="120" rx="24" fill={a} fillOpacity="0.25" /><rect x="480" y="90" width="100" height="100" rx="50" fill="#FFC400" fillOpacity="0.3" /><rect x="380" y="150" width="90" height="90" rx="12" fill="#0054C7" fillOpacity="0.18" /></svg>;
    case 'orbit': // Customer Operations Centre: customer orbits
      return <svg {...common}><g fill="none" stroke={a} strokeOpacity="0.35"><circle cx="500" cy="120" r="50" /><circle cx="500" cy="120" r="95" /><circle cx="500" cy="120" r="140" strokeOpacity="0.18" /></g><circle cx="500" cy="120" r="10" fill={a} fillOpacity="0.6" /><circle cx="545" cy="98" r="6" fill="#FFC400" fillOpacity="0.7" /><circle cx="410" cy="150" r="6" fill="#0054C7" fillOpacity="0.6" /></svg>;
    case 'blueprint': // Automation Engineering Studio: blueprint grid and a flow
      return <svg {...common}><defs><pattern id="bp" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke={a} strokeOpacity="0.14" /></pattern></defs><rect width="600" height="300" fill="url(#bp)" /><g stroke={a} strokeOpacity="0.55" fill="none"><rect x="380" y="60" width="60" height="34" rx="6" /><rect x="480" y="120" width="60" height="34" rx="6" /><rect x="380" y="180" width="60" height="34" rx="6" /><path d="M440 77h20v60h20M440 197h20v-60" /></g></svg>;
  }
}
