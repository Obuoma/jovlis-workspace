import { ArrowUpRight, FlaskConical } from 'lucide-react';
import { launchLab } from '../../simlab/launch';
import { useLab } from '../../lab/LabContext';
import type { Dashboard } from '../../lab/api';
import { Badge, Button, Card, EmptyState } from '../../design-system/components/ui';
import { ErrorNotice, LockNotice, Skeleton, useLabCall } from './common';
import { appByKey } from '../registry';

/** Lists the exercises the server knows about, each with the server's access decision. */
export function LabHome({ go }: { go: (to: string) => void }) {
  const api = useLab();
  const [s, reload] = useLabCall<Dashboard>(() => api.dashboard(), [api]);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <section className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-[#081426] px-6 py-6 text-white">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[22px] font-semibold">Simulation Lab</h2>
          <p className="mt-1 max-w-xl text-[14px] text-white/75">Your virtual workplace opens in its own tab, with the workspaces and applications your plan includes. Your progress here comes with you.</p>
        </div>
        <Button size="lg" variant="go" icon={ArrowUpRight} onClick={() => launchLab()}>Launch Simulation Lab</Button>
      </section>
      <Card>
        <p className="text-[13px] text-text-2">
          The Simulation Lab is your practice workplace. Lessons and lectures are in Lecture Materials; each exercise here opens once you complete the lesson that teaches it. Every record is fictional and nothing is sent to real people.
        </p>
      </Card>
      {s.state === 'loading' && <Card><Skeleton /></Card>}
      {s.state === 'error' && <ErrorNotice error={s.error} onRetry={reload} />}
      {s.state === 'ready' && (s.data.exercises.length === 0 ? <Card><EmptyState icon={FlaskConical} title="No exercises yet" body="Exercises appear here once their lessons are published." /></Card> : (
        <ul className="space-y-3">
          {s.data.exercises.map((e) => {
            const app = appByKey(e.app);
            return (
              <li key={e.key}>
                <Card>
                  <div className="flex flex-wrap items-center gap-3">
                    {app && <app.icon size={18} aria-hidden className="text-text-2" />}
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold">{e.title}</div>
                      <div className="text-[12px] text-text-2">{app?.name ?? e.app} practice</div>
                    </div>
                    {e.decision.allowed ? (
                      <><Badge tone="success">Unlocked</Badge><Button variant="primary" onClick={() => go(`/lab/practice/${e.key}`)}>Start practice</Button></>
                    ) : <Badge>Locked</Badge>}
                    <Button variant="ghost" onClick={() => go(`/lectures/${e.lesson_id}`)}>View lesson</Button>
                  </div>
                  {!e.decision.allowed && <div className="mt-3"><LockNotice decision={e.decision} go={go} /></div>}
                </Card>
              </li>
            );
          })}
        </ul>
      ))}
    </div>
  );
}
