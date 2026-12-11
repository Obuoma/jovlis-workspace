import { ArrowUpRight, BookCheck, CreditCard, Presentation, ShieldCheck, Users, Workflow } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { IntegrationOverview } from '../../lab/api';
import { Badge, PageHeader, Section, StatusTag, type FeatureStatus } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton, useLabCall } from './common';

/** Review links for the owner. These are private claude.ai pages, visible only to people they are shared with. */
const CRM_REVIEW_URL = 'https://claude.ai/artifact/2ncQm7FJEKf9ksTn56t7u6';

/**
 * Administrator dashboard. The integration figures come from lab_admin_integration_overview, which the
 * server refuses for anyone without an administrator role. Other panels state their build status.
 */
export function AdminDashboard({ go }: { go: (to: string) => void }) {
  const api = useLab();
  const [s, reload] = useLabCall<IntegrationOverview>(() => api.integrationOverview(), [api]);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader eyebrow="Administration" title="Academy operations" description="Review queues, integrations and platform safeguards. Only administrators can open this page; the server checks the role on every request." />

      <div className="grid gap-x-12 lg:grid-cols-2">
        <Section title="Academic review">
          <Row icon={BookCheck} title="CRM Level 1 academic approval" status="approval"
            body="25 lessons with the 3 major and 6 minor corrections, ready for your lesson-by-lesson approval."
            action={<a href={CRM_REVIEW_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-text hover:underline">Open review <ArrowUpRight size={14} aria-hidden /></a>} />
          <Row icon={Presentation} title="Lecture Design Studio" status="dev"
            body="Design variants, slide comments and the four approvals. Built in the lecture presentations workstream."
            action={<button onClick={() => go('/admin/lecture-studio')} className="text-[13px] font-medium text-brand-text hover:underline">Open studio</button>} />
          <Row icon={BookCheck} title="Curriculum publication" status="live"
            body="Nothing is published to students without an academic reviewer's approval. Automated review can never approve." />
        </Section>

        <Section title="Platform safeguards">
          <Row icon={ShieldCheck} title="Lecture protection" status="dev" body="Slides served one at a time with a burned-in personal watermark; originals staff-only. 29 of 29 security tests pass on dev." />
          <Row icon={Users} title="Student data isolation" status="dev" body="Row Level Security on every lab table; cross-student access refused and audited. Covered by the 51-test lab suite." />
          <Row icon={CreditCard} title="Payments" status="planned" body="Mock payment adapter only. Paystack awaits your confirmation of USD plans; no live payments." />
        </Section>
      </div>

      <Section title="GoHighLevel integration" action={s.state === 'ready' ? <Badge tone={s.data.adapter === 'live' ? 'warning' : 'neutral'}>Adapter: {s.data.adapter}</Badge> : undefined}>
        {s.state === 'loading' && <Skeleton lines={3} />}
        {s.state === 'error' && <ErrorNotice error={s.error} onRetry={reload} />}
        {s.state === 'ready' && (
          <>
            {s.data.adapter !== 'live' && <p className="mb-5 text-[14px] text-text-2">No requests reach GoHighLevel from this environment. The live test waits for your named staff test contact.</p>}
            <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
              <Fig label="Awaiting verification" value={s.data.verification_queue} />
              <Fig label="Dead letters" value={s.data.dead_letters.length} />
              <Fig label="Contacts mapped" value={s.data.contact_mappings.total} />
              <Fig label="Outbox pending" value={s.data.outbox.pending ?? 0} />
            </div>
            <div className="mt-4"><button onClick={() => go('/admin/integrations')} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-text hover:underline"><Workflow size={14} aria-hidden />Integration details</button></div>
          </>
        )}
      </Section>

      <Section title="Students and enrolments" action={<StatusTag status="planned" />}>
        <p className="text-[14px] text-text-2">Student search, enrolment changes and progress reports for staff are not built yet. They will read from the same Supabase records students see, never from GoHighLevel.</p>
      </Section>
    </div>
  );
}

function Row({ icon: Icon, title, body, status, action }: { icon: typeof Users; title: string; body: string; status: FeatureStatus; action?: React.ReactNode }) {
  return (
    <div className="flex gap-4 border-b border-line py-4 last:border-0">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2"><Icon size={18} aria-hidden className="text-text-2" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><span className="text-[15px] font-medium">{title}</span><StatusTag status={status} /></div>
        <p className="mt-1 text-[13px] leading-relaxed text-text-2">{body}</p>
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

function Fig({ label, value }: { label: string; value: number }) {
  return <div><div className="font-display text-[30px] font-semibold tabular-nums">{value}</div><div className="text-[12px] text-text-2">{label}</div></div>;
}
