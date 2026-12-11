import { CheckCircle2, FlaskConical, Lock, Presentation } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { LessonSummary } from '../../lab/api';
import { Badge, Button, Card, EmptyState } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, useLabCall } from './common';

/**
 * Learning area: the student's lessons and lectures, grouped by programme, level and module.
 * Lectures open in the secure viewer; practice happens separately in the Simulation Lab.
 */
export function LectureMaterials({ go }: { go: (to: string) => void }) {
  const api = useLab();
  const [s, reload] = useLabCall<{ lessons: LessonSummary[] }>(() => api.myLessons(), [api]);
  if (s.state === 'loading') return <Card><Skeleton lines={5} /></Card>;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const lessons = s.data.lessons;
  if (lessons.length === 0) {
    return <Card><EmptyState icon={Presentation} title="No lessons yet" body="Lessons appear here for the programmes in your plan once they are published." /></Card>;
  }
  const groups = new Map<string, LessonSummary[]>();
  for (const l of lessons) {
    const k = `${l.programme} · Level ${l.level} · Module ${l.module}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  const done = lessons.filter((l) => l.completed).length;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Card>
        <p className="text-[13px] text-text-2">
          Your lessons and lectures. Lectures are view-only and carry your name. When a lesson has a practical exercise, it opens in the Simulation Lab.
        </p>
        <div className="mt-2 text-[12px] text-text-2">{done} of {lessons.length} lessons completed</div>
      </Card>
      {[...groups.entries()].map(([title, items]) => (
        <Card key={title} title={title} padded={false}>
          <ul className="divide-y divide-line">
            {items.map((l) => (
              <li key={l.lesson_id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                <span className="w-6 shrink-0 text-[12px] tabular-nums text-text-2">{l.position}</span>
                <a href={`#/lectures/${l.lesson_id}`} onClick={(e) => { e.preventDefault(); go(`/lectures/${l.lesson_id}`); }}
                  className="min-w-0 flex-1 text-[13px] underline-offset-2 hover:underline">{l.title}</a>
                {l.completed && <Badge tone="success" icon={CheckCircle2}>Completed</Badge>}
                {!l.entitled && <Badge icon={Lock}>Not in your plan</Badge>}
                {l.entitled && (l.lecture_published
                  ? <Button size="sm" icon={Presentation} onClick={() => go(`/lectures/${l.lesson_id}/view`)}>View lecture</Button>
                  : <span className="text-[12px] text-text-2">Lecture not published yet</span>)}
                {l.entitled && l.has_practice && (
                  <Button size="sm" variant="ghost" icon={FlaskConical} onClick={() => go(`/lectures/${l.lesson_id}`)}>Practise in Simulation Lab</Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
