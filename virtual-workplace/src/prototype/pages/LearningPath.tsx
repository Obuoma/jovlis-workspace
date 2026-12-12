import { useState } from 'react';
import { CheckCircle2, ChevronDown, Circle, Clock, FlaskConical, Lock, PlayCircle } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { Curriculum, CurriculumLesson, CurriculumLevel, CurriculumModule } from '../../lab/api';
import { Button, Meter, PageHeader, StatusTag, cx } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, useLabCall } from './common';
import { PLANS, PROGRAMMES, programme as prog, type ProgrammeCode } from '../registry';

const PLAN_FOR_LEVEL = Object.values(PLANS).reduce<Record<number, string>>((m, p) => ({ ...m, [p.level]: p.name }), {});
const hours = (mins: number) => (mins >= 60 ? `${Math.round(mins / 6) / 10} h` : `${mins} min`);
const sumMinutes = (ls: CurriculumLesson[]) => ls.reduce((t, l) => t + (l.minutes ?? 0), 0);

/** Plain-language reason a lesson is locked. Decided by the server; this only words it. */
export function lockText(l: CurriculumLesson): string {
  switch (l.lock_reason) {
    case 'level_too_low': return `Opens at Level ${l.level} (${PLAN_FOR_LEVEL[l.level] ?? 'a higher'} plan).`;
    case 'prerequisites_missing': return `Complete “${l.prerequisites[0]?.title ?? 'the previous lesson'}” first.`;
    case 'not_enrolled': return 'This programme is not in your plan.';
    case 'subscription_inactive': return 'Your subscription is not active.';
    default: return 'Locked.';
  }
}

/** Learning Path page: one programme at a time, chosen with the tabs. */
export function LearningPath({ code, go }: { code?: string; go: (to: string) => void }) {
  const api = useLab();
  const active = (PROGRAMMES.find((p) => p.code === code) ?? PROGRAMMES[3]).code;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader eyebrow="Learning Path" title="Your curriculum, step by step"
        description="Every programme runs from Level 1 (Beginner) to Level 5 (Master Practitioner): 25 modules and 125 core lessons. Open a module to see its lessons, practice and what unlocks next." />
      <div role="tablist" aria-label="Programmes" className="mb-8 flex gap-1 overflow-x-auto border-b border-line">
        {PROGRAMMES.map((p) => (
          <button key={p.code} role="tab" aria-selected={p.code === active} onClick={() => go(`/learning/${p.code}`)}
            className={cx('relative flex shrink-0 items-center gap-2 px-3 pb-3 pt-1 text-[14px]', p.code === active ? 'font-semibold text-text' : 'text-text-2 hover:text-text')}>
            <p.icon size={16} aria-hidden style={{ color: `var(${p.accentTextVar})` }} />{p.name}
            {p.code === active && <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 rounded bg-brand" />}
          </button>
        ))}
      </div>
      <CurriculumTree key={active} code={active} api={api} go={go} />
    </div>
  );
}

export function CurriculumTree({ code, api, go, compact }: { code: ProgrammeCode; api: ReturnType<typeof useLab>; go: (to: string) => void; compact?: boolean }) {
  const [s, reload] = useLabCall<Curriculum>(() => api.curriculum(code), [api, code]);
  if (s.state === 'loading') return <Skeleton lines={6} />;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const c = s.data;
  return (
    <div>
      {c.placeholder_titles && <p className="mb-4 text-[13px] text-text-2"><StatusTag status="demo" /> Lesson titles are placeholders in this build.</p>}
      {!c.enrolled && (
        <p className="mb-6 rounded-lg border border-line bg-surface-2 px-4 py-3 text-[14px] text-text-2">
          {prog(code).name} is not in your plan. You can browse the curriculum; lessons open when the programme is added to your subscription.
        </p>
      )}
      <ol className="space-y-8">
        {c.levels.map((lv) => <LevelBlock key={lv.level} lv={lv} go={go} compact={compact} current={c.enrolled && lv.level === Math.max(1, Math.min(c.max_level, firstOpenLevel(c)))} />)}
      </ol>
    </div>
  );
}

function firstOpenLevel(c: Curriculum) {
  return c.levels.find((l) => l.modules.some((m) => m.lessons.some((x) => x.state !== 'completed')))?.level ?? c.max_level;
}

function LevelBlock({ lv, go, current, compact }: { lv: CurriculumLevel; go: (to: string) => void; current: boolean; compact?: boolean }) {
  const all = lv.modules.flatMap((m) => m.lessons);
  const done = all.filter((l) => l.state === 'completed').length;
  const pct = all.length ? (done / all.length) * 100 : 0;
  return (
    <li className="relative pl-12">
      <span aria-hidden className={cx('absolute left-0 top-0 grid size-9 place-items-center rounded-full border text-[14px] font-semibold',
        done === all.length && all.length > 0 ? 'border-transparent bg-brand-green text-green-ink' : lv.unlocked ? 'border-brand bg-surface text-brand-text' : 'border-line bg-surface-2 text-muted')}>
        {lv.unlocked ? lv.level : <Lock size={14} />}
      </span>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-display text-[20px] font-semibold tracking-tight">Level {lv.level} · {lv.name}</h3>
        <span className="text-[13px] text-text-2">{lv.modules.length} modules · {all.length} lessons{lv.hours ? ` · about ${lv.hours} hours` : ''}</span>
        {current && <span className="rounded-full bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-brand-text">Current level</span>}
      </div>
      {lv.project && <p className="mt-1 text-[13px] text-text-2">Level project: {lv.project}</p>}
      {!lv.unlocked && <p className="mt-1 text-[13px] text-text-2">Opens with the {PLAN_FOR_LEVEL[lv.level] ?? 'next'} plan or above.</p>}
      {lv.unlocked && <div className="mt-3 flex max-w-md items-center gap-3"><Meter value={pct} label={`Level ${lv.level} progress`} /><span className="shrink-0 text-[12px] tabular-nums text-text-2">{done}/{all.length}</span></div>}
      <div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {lv.modules.map((m) => <ModuleRow key={m.module} m={m} go={go} defaultOpen={!compact && current && m.lessons.some((l) => l.state === 'available')} />)}
      </div>
    </li>
  );
}

function ModuleRow({ m, go, defaultOpen }: { m: CurriculumModule; go: (to: string) => void; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const done = m.lessons.filter((l) => l.state === 'completed').length;
  const mins = sumMinutes(m.lessons);
  const id = `module-${m.module}`;
  return (
    <div>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={id}
        className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-hover">
        <span className="w-20 shrink-0 text-[12px] font-semibold uppercase tracking-wide text-text-2">Module {m.module}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{m.title ?? m.lessons[0]?.title}</span>
          <span className="block text-[12px] text-text-2">{m.lessons.length} lessons{mins ? ` · ${hours(mins)}` : ''}</span>
        </span>
        <span className="hidden w-32 items-center gap-2 sm:flex"><Meter size="sm" value={(done / Math.max(1, m.lessons.length)) * 100} label={`Module ${m.module} progress`} /><span className="text-[12px] tabular-nums text-text-2">{done}/{m.lessons.length}</span></span>
        <ChevronDown size={18} aria-hidden className={cx('shrink-0 text-text-2 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul id={id} className="border-t border-line bg-bg/40">
          {m.lessons.map((l) => <LessonRow key={l.lesson_id} l={l} go={go} />)}
        </ul>
      )}
    </div>
  );
}

function LessonRow({ l, go }: { l: CurriculumLesson; go: (to: string) => void }) {
  const locked = l.state === 'locked';
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 sm:pl-[116px]">
      <span className="shrink-0" aria-label={l.state === 'completed' ? 'Completed' : locked ? 'Locked' : 'Available'}>
        {l.state === 'completed' ? <CheckCircle2 size={18} className="text-green-text" /> : locked ? <Lock size={16} className="text-muted" /> : <Circle size={18} className="text-brand-text" />}
      </span>
      <div className="min-w-0 flex-1">
        <a href={`#/lectures/${l.lesson_id}`} onClick={(e) => { e.preventDefault(); go(`/lectures/${l.lesson_id}`); }}
          className={cx('text-[14px] underline-offset-2 hover:underline', locked ? 'text-text-2' : 'text-text')}>
          {l.module}.{l.position} {l.title}
        </a>
        <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-text-2">
          {l.minutes ? <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden />{hours(l.minutes)}</span> : null}
          {l.has_practice && <span className="inline-flex items-center gap-1"><FlaskConical size={12} aria-hidden />Simulation Lab practice</span>}
          {locked && <span>{lockText(l)}</span>}
        </div>
      </div>
      {!locked && (
        <div className="flex gap-2">
          {l.lecture_published
            ? <Button size="sm" variant={l.state === 'available' ? 'primary' : 'secondary'} icon={PlayCircle} onClick={() => go(`/lectures/${l.lesson_id}/view`)}>{l.state === 'completed' ? 'Review' : 'Start'}</Button>
            : <span className="self-center text-[12px] text-text-2">Lecture not published yet</span>}
        </div>
      )}
    </li>
  );
}
