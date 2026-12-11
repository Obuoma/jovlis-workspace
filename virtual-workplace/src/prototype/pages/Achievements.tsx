import { Award, BadgeCheck, Clock, ShieldAlert } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { Credential, CredentialStatus } from '../../lab/api';
import { Badge, Card, EmptyState } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, fmtTime, useLabCall } from './common';

const STATUS: Record<CredentialStatus, { label: string; tone: 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info' | 'brand' }> = {
  not_eligible: { label: 'Not started', tone: 'neutral' },
  in_progress: { label: 'In progress', tone: 'info' },
  eligible: { label: 'Eligible', tone: 'brand' },
  pending_issuance: { label: 'Being issued', tone: 'warning' },
  issued: { label: 'Issued', tone: 'gold' },
  failed: { label: 'Issuing delayed', tone: 'danger' },
  revoked: { label: 'Revoked', tone: 'danger' },
};
const KIND: Record<Credential['kind'], string> = {
  certificate: 'Certificates', academic_badge: 'Academic badges', practical_badge: 'Practical badges', community_badge: 'Community badges',
};

/**
 * Shows the student's credentials exactly as the server reports them. A credential reads "Issued" only
 * after GoHighLevel confirms issuance (or an administrator verifies it); nothing is awarded here.
 */
export function Achievements() {
  const api = useLab();
  const [s, reload] = useLabCall<{ credentials: Credential[] }>(() => api.myCredentials(), [api]);
  if (s.state === 'loading') return <Card><Skeleton lines={4} /></Card>;
  if (s.state === 'error') return <ErrorNotice error={s.error} onRetry={reload} />;
  const creds = s.data.credentials;
  const groups = (Object.keys(KIND) as Credential['kind'][]).map((k) => [k, creds.filter((c) => c.kind === k)] as const).filter(([, xs]) => xs.length);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Card>
        <p className="text-[13px] text-text-2">
          Certificates and badges are earned by completing lessons and passing assessments. A subscription alone never earns one. Issued credentials are delivered through the JOVLIS student portal.
        </p>
      </Card>
      {groups.length === 0 ? (
        <Card><EmptyState icon={Award} title="No credentials yet" body="Complete lessons and pass practical assessments to start earning badges and certificates." /></Card>
      ) : groups.map(([kind, xs]) => (
        <Card key={kind} title={KIND[kind]}>
          <ul className="divide-y divide-line">
            {xs.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                {c.status === 'issued' ? <BadgeCheck size={18} className="text-gold-text" aria-hidden /> : c.status === 'failed' ? <ShieldAlert size={18} className="text-danger-text" aria-hidden /> : <Clock size={18} className="text-text-2" aria-hidden />}
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium">{c.title}</div>
                  <div className="text-[12px] text-text-2">
                    {c.requirements_total > 0 && `${c.requirements_met} of ${c.requirements_total} requirements met`}
                    {c.issued_at && ` · Issued ${fmtTime(c.issued_at)}`}
                    {c.status === 'pending_issuance' && ' · Waiting for confirmation from the student portal'}
                  </div>
                </div>
                {c.test_fixture && <Badge>Development fixture</Badge>}
                <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                {c.credential_url && <a className="text-[12.5px] font-medium text-brand-text underline" href={c.credential_url} target="_blank" rel="noreferrer">View</a>}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
