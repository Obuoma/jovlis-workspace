import { Award, BadgeCheck, CheckCircle2, FolderKanban, GraduationCap, Milestone, ShieldCheck } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { Credential, CredentialStatus, Dashboard } from '../../lab/api';
import { Badge, Meter, PageHeader, Section, StatusTag, cx } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, fmtTime, useLabCall } from './common';
import { programme as prog, type ProgrammeCode } from '../registry';

const STATUS: Record<CredentialStatus, { label: string; tone: 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info' | 'brand' }> = {
  not_eligible: { label: 'Not started', tone: 'neutral' },
  in_progress: { label: 'In progress', tone: 'info' },
  eligible: { label: 'Eligible', tone: 'brand' },
  pending_issuance: { label: 'Being issued', tone: 'warning' },
  issued: { label: 'Issued', tone: 'gold' },
  failed: { label: 'Issuing delayed', tone: 'danger' },
  revoked: { label: 'Revoked', tone: 'danger' },
};
const TABS = [
  { key: '', label: 'Overview' },
  { key: 'certificates', label: 'My Certificates' },
  { key: 'badges', label: 'My Badges' },
  { key: 'competencies', label: 'My Competencies' },
  { key: 'portfolio', label: 'My Portfolio' },
  { key: 'verification', label: 'Verification' },
  { key: 'milestones', label: 'Academic milestones' },
];

/**
 * Achievements dashboard. Credentials show exactly what the server reports: "Issued" only after
 * GoHighLevel confirms issuance or an administrator verifies it. Test credentials are labelled as such.
 */
export function Achievements({ tab = '', go }: { tab?: string; go: (to: string) => void }) {
  const api = useLab();
  const [s, reload] = useLabCall<{ credentials: Credential[] }>(() => api.myCredentials(), [api]);
  const [d] = useLabCall<Dashboard>(() => api.dashboard(), [api]);
  const t = TABS.some((x) => x.key === tab) ? tab : '';
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="Career Development" title="Achievements" description="Certificates, badges and competencies you have earned, and the evidence behind them." />
      <div role="tablist" aria-label="Achievements" className="mb-8 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((x) => (
          <button key={x.key} role="tab" aria-selected={x.key === t} onClick={() => go(`/achievements${x.key ? '/' + x.key : ''}`)}
            className={cx('relative shrink-0 px-3 pb-3 pt-1 text-[14px]', x.key === t ? 'font-semibold text-text' : 'text-text-2 hover:text-text')}>
            {x.label}{x.key === t && <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 rounded bg-brand" />}
          </button>
        ))}
      </div>
      {s.state === 'loading' && <Skeleton lines={5} />}
      {s.state === 'error' && <ErrorNotice error={s.error} onRetry={reload} />}
      {s.state === 'ready' && <Body tab={t} creds={s.data.credentials} d={d.state === 'ready' ? d.data : null} go={go} />}
    </div>
  );
}

function Body({ tab, creds, d, go }: { tab: string; creds: Credential[]; d: Dashboard | null; go: (to: string) => void }) {
  const certs = creds.filter((c) => c.kind === 'certificate');
  const badges = creds.filter((c) => c.kind !== 'certificate');
  const issued = creds.filter((c) => c.status === 'issued');
  if (tab === 'certificates') return <CredList items={certs} empty="Certificates are awarded when every requirement of a level is met and the final assessment is passed." />;
  if (tab === 'badges') return <CredList items={badges} empty="Badges recognise practical skills and community contributions." />;
  if (tab === 'competencies') return <Competencies d={d} />;
  if (tab === 'portfolio') return <Portfolio />;
  if (tab === 'verification') return <Verification issued={issued} />;
  if (tab === 'milestones') return <Milestones d={d} />;
  return (
    <>
      <div className="mb-10 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Big icon={GraduationCap} value={certs.filter((c) => c.status === 'issued' && !c.test_fixture).length} label="Certificates" />
        <Big icon={BadgeCheck} value={badges.filter((c) => c.status === 'issued' && !c.test_fixture).length} label="Badges" />
        <Big icon={Award} value={d?.competencies.length ?? 0} label="Competencies" />
        <Big icon={CheckCircle2} value={d?.completed_lessons.length ?? 0} label="Lessons completed" />
      </div>
      <p className="-mt-6 mb-10 text-[12px] text-text-2">Counts exclude development test credentials. <button className="text-brand-text underline-offset-2 hover:underline" onClick={() => go('/learning')}>See what each level requires</button></p>
      <Section title="In progress and recently issued"><CredList items={creds.filter((c) => c.status !== 'not_eligible')} empty="Nothing in progress yet." /></Section>
    </>
  );
}

function Big({ icon: Icon, value, label }: { icon: typeof Award; value: number; label: string }) {
  return <div><Icon size={20} aria-hidden className="text-gold-text" /><div className="mt-2 font-display text-[34px] font-semibold tabular-nums">{value}</div><div className="text-[13px] text-text-2">{label}</div></div>;
}

function CredList({ items, empty }: { items: Credential[]; empty: string }) {
  if (items.length === 0) return <p className="text-[14px] text-text-2">{empty}</p>;
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {items.map((c) => {
        const st = STATUS[c.status];
        const pct = c.requirements_total ? (c.requirements_met / c.requirements_total) * 100 : 0;
        return (
          <li key={c.id} className={cx('relative overflow-hidden rounded-2xl border p-6', c.status === 'issued' ? 'border-[color-mix(in_srgb,var(--gold)_55%,transparent)] bg-surface' : 'border-line bg-surface')}>
            {c.status === 'issued' && <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gold" />}
            <div className="flex items-start gap-3">
              {c.kind === 'certificate' ? <GraduationCap size={22} aria-hidden className="mt-0.5 text-gold-text" /> : <BadgeCheck size={22} aria-hidden className="mt-0.5 text-brand-text" />}
              <div className="min-w-0 flex-1">
                <div className="font-display text-[17px] font-semibold leading-snug">{c.title}</div>
                <div className="mt-1 text-[12px] text-text-2">{c.programme ? prog(c.programme as ProgrammeCode).name : 'All programmes'}{c.level ? ` · Level ${c.level}` : ''}</div>
              </div>
              <Badge tone={st.tone}>{st.label}</Badge>
            </div>
            {c.test_fixture && <p className="mt-3 rounded-md bg-[color-mix(in_srgb,var(--warning)_12%,transparent)] px-2 py-1 text-[12px] text-warning">Development test credential. Not a real achievement.</p>}
            {c.status !== 'issued' && c.requirements_total > 0 && (
              <div className="mt-4 flex items-center gap-3"><Meter size="sm" value={pct} label={`${c.title} requirements`} /><span className="shrink-0 text-[12px] tabular-nums text-text-2">{c.requirements_met}/{c.requirements_total} requirements</span></div>
            )}
            {c.status === 'issued' && <div className="mt-4 text-[12px] text-text-2">Issued {c.issued_at ? fmtTime(c.issued_at) : ''} · {c.verification.replace(/_/g, ' ')}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function Competencies({ d }: { d: Dashboard | null }) {
  if (!d) return <Skeleton lines={3} />;
  if (d.competencies.length === 0) return <p className="text-[14px] text-text-2">Competencies are evidenced by passing Simulation Lab practical exercises and confirmed at module assessments.</p>;
  return (
    <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
      {d.competencies.map((c) => (
        <li key={c.key} className="flex items-center gap-4 px-6 py-4">
          <Award size={20} aria-hidden className="text-gold-text" />
          <div className="min-w-0 flex-1"><div className="text-[15px] font-medium">{c.name}</div><div className="text-[12px] text-text-2">Evidenced {fmtTime(c.achieved_at)}</div></div>
          <Badge tone={c.provisional ? 'info' : 'success'}>{c.provisional ? 'Provisional' : 'Confirmed'}</Badge>
        </li>
      ))}
    </ul>
  );
}

function Portfolio() {
  return (
    <Section title="My Portfolio" action={<StatusTag status="planned" />}>
      <div className="flex gap-4 rounded-2xl border border-dashed border-line p-8">
        <FolderKanban size={24} aria-hidden className="shrink-0 text-text-2" />
        <p className="max-w-xl text-[14px] text-text-2">Your portfolio will collect the evidence you produce in lessons and the Simulation Lab (documents, CRM records, campaigns, automations) so you can share selected pieces with employers. It is not built yet.</p>
      </div>
    </Section>
  );
}

function Verification({ issued }: { issued: Credential[] }) {
  const real = issued.filter((c) => !c.test_fixture && c.credential_url);
  return (
    <Section title="Credential verification">
      <div className="mb-6 flex gap-4 rounded-2xl border border-line bg-surface p-6">
        <ShieldCheck size={24} aria-hidden className="shrink-0 text-brand-text" />
        <p className="max-w-2xl text-[14px] text-text-2">Employers verify a JOVLIS certificate or badge through its verification link, issued by the JOVLIS credential system on GoHighLevel. A credential shows here once issuance is confirmed, never just because it was requested.</p>
      </div>
      {real.length === 0 ? <p className="text-[14px] text-text-2">No verifiable credentials yet.</p> : (
        <ul className="space-y-2">{real.map((c) => <li key={c.id} className="text-[14px]"><a className="text-brand-text underline" href={c.credential_url!} target="_blank" rel="noreferrer">{c.title}</a></li>)}</ul>
      )}
    </Section>
  );
}

function Milestones({ d }: { d: Dashboard | null }) {
  if (!d) return <Skeleton lines={3} />;
  const rows = [
    ...d.progress.map((p) => ({ key: `p-${p.programme}`, done: p.completed >= p.total && p.total > 0, title: `${prog(p.programme as ProgrammeCode).name}: complete Level ${p.level} lessons`, detail: `${p.completed} of ${p.total} lessons` })),
    { key: 'first-lesson', done: d.completed_lessons.length > 0, title: 'Complete your first lesson', detail: `${d.completed_lessons.length} completed` },
    { key: 'first-practice', done: d.practice.passed > 0, title: 'Pass your first Simulation Lab exercise', detail: `${d.practice.passed} passed` },
    { key: 'first-competency', done: d.competencies.length > 0, title: 'Evidence your first competency', detail: `${d.competencies.length} evidenced` },
  ];
  return (
    <ol className="relative space-y-6 border-l border-line pl-8">
      {rows.map((r) => (
        <li key={r.key} className="relative">
          <span aria-hidden className={cx('absolute -left-[41px] grid size-5 place-items-center rounded-full border-2', r.done ? 'border-transparent bg-brand-green' : 'border-line bg-surface')}>{r.done && <CheckCircle2 size={12} className="text-green-ink" />}</span>
          <div className="flex items-center gap-2 text-[15px] font-medium"><Milestone size={15} aria-hidden className="text-text-2" />{r.title}</div>
          <div className="text-[13px] text-text-2">{r.detail}</div>
        </li>
      ))}
    </ol>
  );
}
