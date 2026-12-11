import { useEffect, useState } from 'react';
import { useLab } from '../../lab/LabContext';
import type { Decision } from '../../lab/api';
import { reasonTitle } from '../../lab/api';
import { Badge, Card } from '../../design-system/components/ui';
import { APPS, type AppGroup } from '../registry';
import { Skeleton } from './common';

const PROBE: Record<string, string> = { crm: 'crm.contacts', mail: 'mail.compose', sheets: 'sheets.formulas' };
const GROUPS: AppGroup[] = ['Communication', 'Sales and customers', 'Marketing and commerce', 'Data and research', 'Automation and AI', 'Workplace'];

/** The 39 shared applications. Build status is ours; lock state comes from the server. */
export function Catalogue() {
  const api = useLab();
  const [dec, setDec] = useState<Record<string, Decision> | null>(null);
  useEffect(() => { api.featureDecisions(Object.values(PROBE)).then(setDec, () => setDec({})); }, [api]);
  if (!dec) return <Card><Skeleton /></Card>;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {GROUPS.map((g) => (
        <section key={g} aria-labelledby={`g-${g}`}>
          <h2 id={`g-${g}`} className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-text-2">{g}</h2>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {APPS.filter((a) => a.group === g).map((a) => {
              const d = PROBE[a.key] ? dec[PROBE[a.key]] : undefined;
              const status = a.status === 'planned' || !d ? <Badge>Not available yet</Badge> : d.allowed ? <Badge tone="success">Unlocked</Badge> : <Badge>{reasonTitle(d.reason)}</Badge>;
              return (
                <li key={a.key} className="flex items-center gap-3 rounded-[10px] border border-line bg-surface p-3">
                  <a.icon size={18} aria-hidden className="text-text-2" />
                  <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium">{a.name}</div><div className="mt-1">{status}</div></div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
