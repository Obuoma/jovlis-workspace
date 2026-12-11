import { Activity, Award, BookOpen, FlaskConical, Inbox } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { Dashboard as D } from '../../lab/api';
import { Badge, Button, Card, EmptyState, Metric, Progress } from '../../design-system/components/ui';
import { ErrorNotice, LockNotice, Skeleton, fmtTime, useLabCall } from './common';
import { programme as prog, type ProgrammeCode } from '../registry';

const EVENT_LABEL: Record<string, string> = {
  'lesson.completed': 'Lesson completed', 'practice.started': 'Practice started', 'practice.submitted': 'Practice submitted',
  'practice.reset': 'Practice reset', 'contact.created': 'Contact created', 'contact.updated': 'Contact updated', 'competency.achieved': 'Competency achieved',
};

/** Everything shown here comes from lab_dashboard for the signed-in student. Nothing is invented. */
export function Dashboard({ go }: { go: (to: string) => void }) {
  const api = useLab();
  const [s, reload] = useLabCall<D>(() => api.dashboard(), [api]);
  if (s.state === 'loading') return <Card><Skeleton lines={5} /></Card>;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const d = s.data;
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {d.curriculum?.is_test_fixture && (
        <div role="note" className="rounded-md border border-dashed border-line bg-surface-2 px-3 py-1.5 text-[12px] text-text-2">
          Development data: {d.curriculum.label}. This is a test fixture, not approved curriculum.
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric icon={BookOpen} label="Lessons completed" value={d.completed_lessons.length} />
        <Metric icon={FlaskConical} label="Practice attempts" value={d.practice.total} sub={`${d.practice.submitted} submitted, ${d.practice.passed} passed`} />
        <Metric icon={Award} label="Competencies" value={d.competencies.length} />
        <Metric label="Plan" value={d.subscription?.plan_name ?? 'None'} sub={d.subscription ? `Status: ${d.subscription.status}` : 'No active subscription'} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Progress" className="lg:col-span-2">
          {d.progress.length === 0 ? (
            <EmptyState icon={BookOpen} title="No programme yet" body="When your subscription includes a programme, your progress appears here." />
          ) : (
            <ul className="space-y-3">
              {d.progress.map((p) => {
                const pg = prog(p.programme as ProgrammeCode);
                const pct = p.total ? Math.round((p.completed / p.total) * 100) : 0;
                return (
                  <li key={p.programme + p.level}>
                    <div className="mb-1 flex justify-between text-[13px]"><span>{pg?.name ?? p.programme}, Level {p.level}</span><span className="tabular-nums text-text-2">{p.completed} of {p.total} lessons</span></div>
                    <Progress value={pct} label={`${pg?.name ?? p.programme} progress`} accentVar={pg?.accentVar} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="Competencies">
          {d.competencies.length === 0 ? <p className="text-[13px] text-text-2">None yet. Pass a guided practice exercise to earn one.</p> : (
            <ul className="space-y-2 text-[13px]">
              {d.competencies.map((c) => <li key={c.key} className="flex items-start justify-between gap-2"><span>{c.name}</span>{c.provisional && <Badge tone="warning">Provisional</Badge>}</li>)}
            </ul>
          )}
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Practice exercises" className="lg:col-span-2" action={<Button size="sm" variant="ghost" onClick={() => go('/lab')}>Open Simulation Lab</Button>}>
          {d.exercises.length === 0 ? <EmptyState icon={FlaskConical} title="No exercises published" body="Exercises appear once their lessons are published." /> : (
            <ul className="space-y-2">
              {d.exercises.map((e) => (
                <li key={e.key} className="rounded-md border border-line p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-medium">{e.title}</div>
                    {e.decision.allowed ? <Button size="sm" variant="primary" onClick={() => go(`/lab/practice/${e.key}`)}>Practise</Button> : <Badge>Locked</Badge>}
                  </div>
                  {!e.decision.allowed && <div className="mt-2"><LockNotice decision={e.decision} go={go} /></div>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent activity">
          {d.recent_activity.length === 0 ? <EmptyState icon={Inbox} title="Nothing yet" body="Your lessons and practice will show up here." /> : (
            <ul className="space-y-2 text-[13px]">
              {d.recent_activity.map((a, i) => (
                <li key={i} className="flex items-start gap-2"><Activity size={14} className="mt-0.5 text-text-2" aria-hidden /><div><div>{EVENT_LABEL[a.type] ?? a.type}</div><div className="text-[12px] text-text-2">{fmtTime(a.at)}</div></div></li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
