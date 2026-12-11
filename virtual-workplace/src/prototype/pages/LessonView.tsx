import { useState } from 'react';
import { CheckCircle2, Circle, FlaskConical, Presentation } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { LabError, Lesson } from '../../lab/api';
import { Badge, Button, Card } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, useLabCall } from './common';

/**
 * Lesson page. The student marks a lesson complete themselves: nothing is ever auto-completed.
 * The lecture opens in the secure viewer (slide images only, watermarked by the server).
 */
export function LessonView({ id, go }: { id: string; go: (to: string) => void }) {
  const api = useLab();
  const [s, reload] = useLabCall<Lesson>(() => api.lesson(id), [api, id]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<LabError | null>(null);
  if (s.state === 'loading') return <Card><Skeleton /></Card>;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const l = s.data;
  const blocked = l.prerequisites.find((p) => !p.completed);
  const complete = async () => {
    setBusy(true); setErr(null);
    const r = await api.completeLesson(l.lesson_id);
    setBusy(false);
    if (!r.ok) setErr(r.error); else reload();
  };
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Card>
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] text-text-2">Level {l.level} · Module {l.module} · Lesson {l.position}</div>
            <h2 className="font-display text-[18px] font-semibold">{l.title}</h2>
          </div>
          {l.completed ? <Badge tone="success" icon={CheckCircle2}>Completed</Badge> : <Badge>Not completed</Badge>}
        </div>
        <p className="mt-3 text-[13px] text-text-2">View the lecture, then mark the lesson complete when you have finished it.</p>
        {l.prerequisites.length > 0 && (
          <div className="mt-4">
            <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-text-2">Before this lesson</div>
            <ul className="space-y-1 text-[13px]">
              {l.prerequisites.map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  {p.completed ? <CheckCircle2 size={14} className="text-success" aria-label="Completed" /> : <Circle size={14} className="text-text-2" aria-label="Not completed" />}
                  <a href={`#/lectures/${p.id}`} onClick={(e) => { e.preventDefault(); go(`/lectures/${p.id}`); }} className="underline-offset-2 hover:underline">{p.title}</a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {err && <div className="mt-3"><ErrorNotice error={err} /></div>}
        <div className="mt-4 flex flex-wrap gap-2">
          {l.entitled && <Button variant="primary" icon={Presentation} onClick={() => go(`/lectures/${l.lesson_id}/view`)}>View lecture</Button>}
          {!l.completed && <Button onClick={complete} disabled={busy || !l.entitled || !!blocked}>{busy ? 'Saving…' : 'Mark lesson complete'}</Button>}
          {!l.entitled && <span className="self-center text-[12px] text-text-2">Your plan does not include this lesson.</span>}
          {l.entitled && blocked && !l.completed && <span className="self-center text-[12px] text-text-2">Complete the lesson before this one first.</span>}
        </div>
      </Card>
      {l.exercises.length > 0 && (
        <Card title="Practise in Simulation Lab">
          <ul className="space-y-2">
            {l.exercises.map((e) => (
              <li key={e.key} className="flex items-center gap-2 text-[13px]">
                <FlaskConical size={15} aria-hidden className="text-text-2" />
                <span className="flex-1">{e.title}</span>
                <Button size="sm" icon={FlaskConical} onClick={() => go(`/lab/practice/${e.key}`)}>Practise in Simulation Lab</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
