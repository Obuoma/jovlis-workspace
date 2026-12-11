import { useLab } from '../../lab/LabContext';
import type { IntegrationOverview } from '../../lab/api';
import { Badge, Card, Metric } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, useLabCall } from './common';

const Counts = ({ data }: { data: Record<string, number> }) => {
  const entries = Object.entries(data);
  if (!entries.length) return <p className="text-[13px] text-text-2">Nothing recorded.</p>;
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">{entries.map(([k, v]) => <div key={k} className="contents"><dt className="text-text-2">{k.replace(/_/g, ' ')}</dt><dd className="text-right font-medium tabular-nums">{v}</dd></div>)}</dl>;
};

/** Administrator view of the GoHighLevel integration. The server refuses it for anyone without an admin role. */
export function AdminIntegrations() {
  const api = useLab();
  const [s, reload] = useLabCall<IntegrationOverview>(() => api.integrationOverview(), [api]);
  if (s.state === 'loading') return <Card><Skeleton lines={4} /></Card>;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const d = s.data;
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex items-center gap-2"><span className="text-[13px] text-text-2">Adapter</span><Badge tone={d.adapter === 'live' ? 'warning' : 'neutral'}>{d.adapter}</Badge>{d.adapter !== 'live' && <span className="text-[12px] text-text-2">No requests reach GoHighLevel.</span>}</div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Awaiting verification" value={d.verification_queue} />
        <Metric label="Dead letters" value={d.dead_letters.length} />
        <Metric label="Contacts mapped" value={d.contact_mappings.total} sub={`${d.contact_mappings.synced} synced`} />
        <Metric label="Outbox pending" value={d.outbox.pending ?? 0} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Outbox"><Counts data={d.outbox} /></Card>
        <Card title="Credentials"><Counts data={d.credentials} /></Card>
        <Card title="Webhooks"><Counts data={d.webhooks} /></Card>
      </div>
      {d.dead_letters.length > 0 && (
        <Card title="Dead letters">
          <ul className="space-y-1 text-[13px]">{d.dead_letters.map((x) => <li key={x.id}><span className="font-medium">{x.topic}</span> · {x.attempts} attempts · <span className="text-text-2">{x.error ?? 'no error text'}</span></li>)}</ul>
        </Card>
      )}
    </div>
  );
}
