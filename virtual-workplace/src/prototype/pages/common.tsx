import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Lock, RefreshCw } from 'lucide-react';
import type { Decision, LabError, Result } from '../../lab/api';
import { reasonTitle } from '../../lab/api';
import { Button } from '../../design-system/components/ui';

export type Load<T> = { state: 'loading' } | { state: 'error'; error: LabError } | { state: 'ready'; data: T };

/** Runs a lab call and exposes loading / error / ready, plus reload. */
export function useLabCall<T>(fn: () => Promise<Result<T>>, deps: unknown[]): [Load<T>, () => void] {
  const [s, setS] = useState<Load<T>>({ state: 'loading' });
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, deps);
  useEffect(() => {
    let live = true;
    setS({ state: 'loading' });
    run().then(
      (r) => { if (live) setS(r.ok ? { state: 'ready', data: r as T } : { state: 'error', error: r.error }); },
      () => { if (live) setS({ state: 'error', error: { reason: 'network', message: 'Could not reach the Simulation Lab. Check your connection and try again.' } }); },
    );
    return () => { live = false; };
  }, [run, tick]);
  return [s, () => setTick((t) => t + 1)];
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-2">
      {Array.from({ length: lines }, (_, i) => <div key={i} className="skeleton h-4" style={{ width: `${90 - i * 12}%` }} />)}
    </div>
  );
}

export function ErrorNotice({ error, onRetry }: { error: LabError; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md border border-[color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] px-3 py-2 text-[13px]">
      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger-text" aria-hidden />
      <div className="flex-1">
        <div className="font-medium">{reasonTitle(error.reason) === 'Locked' ? 'Something went wrong' : reasonTitle(error.reason)}</div>
        <div className="text-text-2">{error.message}</div>
      </div>
      {onRetry && <Button size="sm" icon={RefreshCw} onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** Shows why something is locked, using only what the server returned. */
export function LockNotice({ decision, go }: { decision: Extract<Decision, { allowed: false }> | LabError; go?: (to: string) => void }) {
  const req = decision.required_lesson;
  return (
    <div role="status" className="flex items-start gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-[13px]">
      <Lock size={15} className="mt-0.5 shrink-0 text-text-2" aria-hidden />
      <div className="flex-1">
        <div className="font-medium">{reasonTitle(decision.reason)}</div>
        <div className="text-text-2">{decision.message}</div>
        {decision.upgrade_plan && <div className="mt-1 text-text-2">Included from the {decision.upgrade_plan} plan.</div>}
      </div>
      {req && go && <Button size="sm" onClick={() => go(`/lab/lesson/${req.id}`)}>Open lesson</Button>}
    </div>
  );
}

export const fmtTime = (iso: string) => {
  try { return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch { return iso; }
};
