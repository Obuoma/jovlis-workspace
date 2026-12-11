import { launchLab } from '../../simlab/launch';
import { ArrowUpRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ArrowRight, Award, BadgeCheck, CalendarDays, FlaskConical, Lightbulb, PlayCircle, Target, UsersRound } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { Communities, Credential, Curriculum, CurriculumLesson, Dashboard as D, LabApi } from '../../lab/api';
import { Button, Meter, PhotoSlot, Section, StatusTag, cx } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, useLabCall } from './common';
import { programme as prog, type ProgrammeCode } from '../registry';
import { levelName } from '../../lab/curriculum';

const GOAL_KEY = 'jovlis.weeklyGoal';

/**
 * Student dashboard. Every figure comes from the signed-in student's records (lab_dashboard,
 * lab_curriculum, lab_my_credentials, lab_my_communities). Sections without a backend yet say so.
 */
export function Dashboard({ go }: { go: (to: string) => void }) {
  const api = useLab();
  const [s, reload] = useLabCall<D>(() => api.dashboard(), [api]);
  const [curricula, setCurricula] = useState<Curriculum[] | null>(null);
  const [creds] = useLabCall<{ credentials: Credential[] }>(() => api.myCredentials(), [api]);
  const [comm] = useLabCall<Communities>(() => api.myCommunities(), [api]);

  useEffect(() => {
    if (s.state !== 'ready') return;
    let live = true;
    loadCurricula(api, s.data.entitlements.map((e) => e.programme)).then((c) => { if (live) setCurricula(c); });
    return () => { live = false; };
  }, [api, s]);

  if (s.state === 'loading') return <Skeleton lines={8} />;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const d = s.data;
  const next = curricula?.map((c) => ({ c, l: c.levels.flatMap((x) => x.modules.flatMap((m) => m.lessons)).find((l) => l.state === 'available') })).find((x) => x.l);
  const firstName = d.student_name?.split(' ')[0];
  const topLevel = Math.max(0, ...d.entitlements.map((e) => e.max_level));

  return (
    <div className="mx-auto max-w-6xl">
      {/* welcome */}
      <section className="mb-12 grid items-center gap-8 lg:grid-cols-[1.25fr_1fr]">
        <div>
          <div className="text-[13px] font-medium text-text-2">{greeting()}{firstName ? `, ${firstName}` : ''}</div>
          <h1 className="mt-2 font-display text-[34px] font-semibold leading-tight tracking-tight md:text-[40px]">Pick up where you left off.</h1>
          <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-text-2">
            {d.subscription ? `${d.subscription.plan_name} plan · ${d.entitlements.length} programme${d.entitlements.length === 1 ? '' : 's'} · up to Level ${topLevel} (${levelName(topLevel)})` : 'No active plan yet.'}
          </p>
          {next?.l ? (
            <div className="mt-8 rounded-2xl border border-line bg-surface p-6 shadow-card">
              <div className="text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: `var(${prog(next.c.programme as ProgrammeCode).accentTextVar})` }}>Continue learning · {prog(next.c.programme as ProgrammeCode).name}</div>
              <div className="mt-2 font-display text-[20px] font-semibold leading-snug">{next.l.title}</div>
              <div className="mt-1 text-[13px] text-text-2">Level {next.l.level} · Module {next.l.module} · Lesson {next.l.position}{next.l.minutes ? ` · about ${next.l.minutes} min` : ''}</div>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button variant="go" size="lg" icon={PlayCircle} onClick={() => go(`/lectures/${next.l!.lesson_id}/view`)}>Continue lecture</Button>
                <Button size="lg" variant="ghost" onClick={() => go(`/learning/${next.c.programme}`)}>Learning Path</Button>
              </div>
            </div>
          ) : curricula && <p className="mt-6 text-[14px] text-text-2">Nothing waiting right now. Open your Learning Path to see what unlocks next.</p>}
        </div>
        <PhotoSlot brief="A diverse group of African professionals learning together in a bright, modern study space; one laptop shows the JOVLIS portal." ratio="5 / 4" />
      </section>

      <div className="grid gap-x-12 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <Section title="Your programmes" action={<Button size="sm" variant="ghost" onClick={() => go('/programmes')}>All programmes <ArrowRight size={14} aria-hidden /></Button>}>
            {d.progress.length === 0 ? <p className="text-[14px] text-text-2">When your plan includes a programme, its progress appears here.</p> : (
              <ul className="divide-y divide-line">
                {d.progress.map((pr) => {
                  const p = prog(pr.programme as ProgrammeCode);
                  return (
                    <li key={pr.programme}>
                      <button onClick={() => go(`/programmes/${p.code}`)} className="flex w-full items-center gap-4 py-4 text-left hover:opacity-90">
                        <span className="grid size-11 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in srgb, var(${p.accentVar}) 18%, transparent)` }}><p.icon size={20} aria-hidden style={{ color: `var(${p.accentTextVar})` }} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-medium">{p.name}</span>
                          <span className="block text-[12px] text-text-2">{p.workspace} · Level {pr.level} ({levelName(pr.level)}) access</span>
                          <span className="mt-2 flex max-w-sm items-center gap-3"><Meter size="sm" value={(pr.completed / Math.max(1, pr.total)) * 100} label={`${p.name} progress`} /><span className="shrink-0 text-[12px] tabular-nums text-text-2">{pr.completed}/{pr.total}</span></span>
                        </span>
                        <ArrowRight size={16} aria-hidden className="text-text-2" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <Section title="Simulation Lab" action={<Button size="sm" variant="go" onClick={() => launchLab()}>Launch Simulation Lab <ArrowUpRight size={14} aria-hidden /></Button>}>
            <div className="mb-4 grid grid-cols-3 gap-4">
              <Figure label="Practice attempts" value={d.practice.total} />
              <Figure label="Submitted" value={d.practice.submitted} />
              <Figure label="Passed" value={d.practice.passed} />
            </div>
            <ul className="space-y-2">
              {d.exercises.map((e) => (
                <li key={e.key} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-4 py-3">
                  <FlaskConical size={17} aria-hidden className="text-text-2" />
                  <span className="min-w-0 flex-1 text-[14px]">{e.title}</span>
                  {e.decision.allowed ? <Button size="sm" variant="go" onClick={() => go(`/lab/practice/${e.key}`)}>Practise</Button> : <span className="text-[12px] text-text-2">{e.decision.message}</span>}
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Recommended for you">
            <Recommendations d={d} curricula={curricula} go={go} />
          </Section>

          <div className="grid gap-x-10 md:grid-cols-2">
            <Section title="Upcoming assignments" action={<StatusTag status="planned" />}>
              <p className="text-[14px] text-text-2">Assignments with due dates will appear here once the assignment service is built.</p>
            </Section>
            <Section title="Upcoming assessments" action={<StatusTag status="planned" />}>
              <p className="text-[14px] text-text-2">Module and level assessments will be scheduled here.</p>
            </Section>
            <Section title="Workshops" action={<StatusTag status="planned" />}>
              <p className="flex gap-2 text-[14px] text-text-2"><CalendarDays size={16} aria-hidden className="mt-0.5 shrink-0" />Live workshops and bridge sessions will be listed here with booking.</p>
            </Section>
            <Section title="Career development" action={<StatusTag status="planned" />}>
              <p className="text-[14px] text-text-2">Portfolio pieces, CV readiness and interview practice will be tracked here.</p>
            </Section>
          </div>
        </div>

        <aside>
          <WeeklyGoal d={d} />

          <Section title="Competencies">
            {d.competencies.length === 0 ? <p className="text-[14px] text-text-2">Pass a practical exercise to evidence your first competency.</p> : (
              <ul className="space-y-3">
                {d.competencies.map((c) => (
                  <li key={c.key} className="flex gap-3"><Award size={17} aria-hidden className="mt-0.5 shrink-0 text-gold-text" />
                    <span><span className="block text-[14px] font-medium">{c.name}</span><span className="text-[12px] text-text-2">{c.provisional ? 'Provisional: confirmed at the module assessment' : 'Confirmed'}</span></span></li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Recent achievements" action={<Button size="sm" variant="ghost" onClick={() => go('/achievements')}>All</Button>}>
            {creds.state !== 'ready' ? <Skeleton lines={2} /> : (() => {
              const issued = creds.data.credentials.filter((c) => c.status === 'issued');
              if (issued.length === 0) return <p className="text-[14px] text-text-2">No certificates or badges issued yet.</p>;
              return (
                <ul className="space-y-3">
                  {issued.slice(0, 3).map((c) => (
                    <li key={c.id} className="flex gap-3"><BadgeCheck size={17} aria-hidden className="mt-0.5 shrink-0 text-brand-text" />
                      <span><span className="block text-[14px] font-medium">{c.title}</span>{c.test_fixture && <span className="text-[12px] text-warning">Test credential, not a real achievement</span>}</span></li>
                  ))}
                </ul>
              );
            })()}
          </Section>

          <Section title="Community" action={<Button size="sm" variant="ghost" onClick={() => go('/community')}>Open</Button>}>
            {comm.state !== 'ready' ? <Skeleton lines={2} /> : (
              <>
                <ul className="space-y-2">
                  {comm.data.groups.filter((g) => g.status === 'active').slice(0, 4).map((g) => (
                    <li key={g.key} className="flex items-center gap-2 text-[14px]"><UsersRound size={15} aria-hidden className="text-text-2" />{g.name}</li>
                  ))}
                </ul>
                <p className="mt-3 text-[12px] text-text-2">Posts and events live in the JOVLIS community on GoHighLevel. A live feed here is not built yet.</p>
              </>
            )}
          </Section>
        </aside>
      </div>
    </div>
  );
}

async function loadCurricula(api: LabApi, codes: string[]): Promise<Curriculum[]> {
  const rs = await Promise.all(codes.map((c) => api.curriculum(c)));
  return rs.flatMap((r) => (r.ok ? [r as Curriculum] : []));
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function Figure({ label, value }: { label: string; value: number }) {
  return <div><div className="font-display text-[28px] font-semibold tabular-nums">{value}</div><div className="text-[12px] text-text-2">{label}</div></div>;
}

/** Rule-based suggestions from the student's own state: nothing invented. */
function Recommendations({ d, curricula, go }: { d: D; curricula: Curriculum[] | null; go: (to: string) => void }) {
  if (!curricula) return <Skeleton lines={3} />;
  const items: { key: string; text: string; why: string; to: string }[] = [];
  for (const c of curricula) {
    const all = c.levels.flatMap((l) => l.modules.flatMap((m) => m.lessons));
    const open = all.filter((l) => l.state === 'available');
    if (open[0]) items.push({ key: `next-${c.programme}`, text: `Continue ${prog(c.programme as ProgrammeCode).name}: ${open[0].title}`, why: 'Next unlocked lesson in your path', to: `/lectures/${open[0].lesson_id}/view` });
    const nearly = nearlyDoneModule(all);
    if (nearly) items.push({ key: `mod-${c.programme}`, text: `Finish Module ${nearly.module} of ${prog(c.programme as ProgrammeCode).name}`, why: `${nearly.left} lesson${nearly.left === 1 ? '' : 's'} left`, to: `/learning/${c.programme}` });
  }
  const untried = d.exercises.find((e) => e.decision.allowed && d.practice.passed === 0);
  if (untried) items.push({ key: 'lab', text: `Practise: ${untried.title}`, why: 'Unlocked and not yet passed', to: `/lab/practice/${untried.key}` });
  if (items.length === 0) return <p className="text-[14px] text-text-2">No suggestions right now.</p>;
  return (
    <ul className="space-y-2">
      {items.slice(0, 4).map((r) => (
        <li key={r.key}>
          <button onClick={() => go(r.to)} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-hover">
            <Lightbulb size={17} aria-hidden className="shrink-0 text-gold-text" />
            <span className="min-w-0 flex-1"><span className="block text-[14px] font-medium">{r.text}</span><span className="block text-[12px] text-text-2">{r.why}</span></span>
            <ArrowRight size={15} aria-hidden className="text-text-2" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function nearlyDoneModule(all: CurriculumLesson[]) {
  const by = new Map<number, CurriculumLesson[]>();
  for (const l of all) by.set(l.module, [...(by.get(l.module) ?? []), l]);
  for (const [module, ls] of by) {
    const left = ls.filter((l) => l.state !== 'completed').length;
    if (left > 0 && left <= 2 && ls.some((l) => l.state === 'completed')) return { module, left };
  }
  return null;
}

/** Weekly goal: the target is the student's own choice (saved on this device); progress is counted from their activity. */
function WeeklyGoal({ d }: { d: D }) {
  const [goal, setGoal] = useState<number>(() => Number(localStorage.getItem(GOAL_KEY)) || 3);
  const weekAgo = Date.now() - 7 * 864e5;
  const doneThisWeek = d.recent_activity.filter((e) => e.type === 'lesson.completed' && Date.parse(e.at) >= weekAgo).length;
  const save = (n: number) => { setGoal(n); localStorage.setItem(GOAL_KEY, String(n)); };
  return (
    <Section title="Weekly goal">
      <div className="flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-full border-4 border-[color-mix(in_srgb,var(--brand-green)_35%,transparent)]"><Target size={20} aria-hidden className="text-green-text" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-medium">{Math.min(doneThisWeek, goal)} of {goal} lessons this week</div>
          <div className="mt-2"><Meter value={(doneThisWeek / goal) * 100} label="Weekly goal progress" /></div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2 text-[12px] text-text-2">
        Target
        {[2, 3, 5, 7].map((n) => (
          <button key={n} onClick={() => save(n)} aria-pressed={goal === n} className={cx('rounded-md border px-2 py-0.5', goal === n ? 'border-brand text-brand-text' : 'border-line hover:bg-hover')}>{n}</button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted">Counted from your recent activity. Your target is saved on this device.</p>
    </Section>
  );
}
