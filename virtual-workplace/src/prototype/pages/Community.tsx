import { ExternalLink, Users } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { Communities, MembershipStatus } from '../../lab/api';
import { Badge, Card, EmptyState } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, useLabCall } from './common';

const STATUS: Record<MembershipStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }> = {
  not_member: { label: 'Not included', tone: 'neutral' },
  pending_grant: { label: 'Access being set up', tone: 'warning' },
  pending_revoke: { label: 'Access ending', tone: 'neutral' },
  active: { label: 'Member', tone: 'success' },
  revoked: { label: 'Access ended', tone: 'neutral' },
  failed: { label: 'Setup delayed', tone: 'danger' },
};

/**
 * Community groups live in the existing GoHighLevel community (not rebuilt here). This page shows which
 * groups the server has granted, and links to the portal. Sign-in there uses the student's own portal
 * login: no shared magic link is stored or generated.
 */
export function Community() {
  const api = useLab();
  const [s, reload] = useLabCall<Communities>(() => api.myCommunities(), [api]);
  if (s.state === 'loading') return <Card><Skeleton lines={4} /></Card>;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const { groups, portal_url } = s.data;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Card
        title="JOVLIS Community"
        action={portal_url ? <a href={portal_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-text underline">Open community <ExternalLink size={13} aria-hidden /></a> : <Badge>Portal link not configured</Badge>}
      >
        <p className="text-[13px] text-text-2">Your groups follow your enrolment. Programme hubs stay open while your subscription is active. Alumni access, once earned, is kept.</p>
      </Card>
      {groups.length === 0 ? <Card><EmptyState icon={Users} title="No community groups" body="Groups appear here once they are set up." /></Card> : (
        <Card padded={false}>
          <ul className="divide-y divide-line">
            {groups.map((g) => (
              <li key={g.key} className="flex items-center gap-3 px-4 py-2.5">
                <Users size={16} className="text-text-2" aria-hidden />
                <span className="flex-1 text-[13.5px]">{g.name}</span>
                <Badge tone={STATUS[g.status].tone}>{STATUS[g.status].label}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
