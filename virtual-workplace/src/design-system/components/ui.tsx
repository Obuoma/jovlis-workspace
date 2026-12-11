import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Camera, Info } from 'lucide-react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'go';
export function Button({ variant = 'secondary', size = 'md', icon: Icon, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; icon?: LucideIcon }) {
  return (
    <button
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
        size === 'sm' ? 'h-8 px-3 text-[13px]' : size === 'lg' ? 'h-11 px-5 text-[15px]' : 'h-9 px-3.5 text-[14px]',
        variant === 'primary' && 'bg-brand text-brand-ink hover:brightness-95',
        variant === 'secondary' && 'border border-line bg-surface text-text hover:bg-hover',
        variant === 'ghost' && 'text-text-2 hover:bg-hover hover:text-text',
        variant === 'danger' && 'bg-danger text-white hover:brightness-110',
        variant === 'go' && 'bg-brand-green text-green-ink font-semibold hover:brightness-95',
        className,
      )}
    >
      {Icon && <Icon size={size === 'sm' ? 14 : size === 'lg' ? 18 : 16} aria-hidden />}
      {children}
    </button>
  );
}

export function Card({ title, action, children, className, padded = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cx('rounded-[10px] border border-line bg-surface shadow-card', className)}>
      {title && (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <h2 className="text-[14px] font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={padded ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

export function Badge({ children, tone = 'neutral', icon: Icon }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'gold' | 'success' | 'warning' | 'danger' | 'info'; icon?: LucideIcon }) {
  const tones: Record<string, string> = {
    neutral: 'bg-surface-2 text-text-2 border-line',
    brand: 'bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] text-brand-text border-[color-mix(in_srgb,var(--brand)_45%,transparent)]',
    gold: 'text-gold-text border-[color-mix(in_srgb,var(--gold)_55%,transparent)] bg-[color-mix(in_srgb,var(--gold)_14%,transparent)]',
    success: 'text-success border-[color-mix(in_srgb,var(--success)_40%,transparent)] bg-[color-mix(in_srgb,var(--success)_10%,transparent)]',
    warning: 'text-warning border-[color-mix(in_srgb,var(--warning)_40%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)]',
    danger: 'text-danger-text border-[color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--danger)_10%,transparent)]',
    info: 'text-info border-[color-mix(in_srgb,var(--info)_40%,transparent)] bg-[color-mix(in_srgb,var(--info)_10%,transparent)]',
  };
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-4', tones[tone])}>
      {Icon && <Icon size={12} aria-hidden />}
      {children}
    </span>
  );
}

export function Progress({ value, label, accentVar = '--brand' }: { value: number; label: string; accentVar?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <div className="h-full rounded-full" style={{ width: `${v}%`, background: `var(${accentVar})` }} />
    </div>
  );
}

export function Metric({ label, value, sub, icon: Icon }: { label: string; value: ReactNode; sub?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="rounded-[10px] border border-line bg-surface p-3 shadow-card">
      <div className="flex items-center gap-1.5 text-[12px] text-text-2">
        {Icon && <Icon size={14} aria-hidden />}
        {label}
      </div>
      <div className="mt-1 text-[22px] font-semibold leading-7 tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-[12px] text-text-2">{sub}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-8 text-center">
      <div className="grid size-10 place-items-center rounded-full bg-surface-2 text-text-2"><Icon size={18} aria-hidden /></div>
      <div className="text-[14px] font-semibold">{title}</div>
      <p className="max-w-sm text-[13px] text-text-2">{body}</p>
      {action}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-surface-2 px-1 font-mono text-[11px] text-text-2">{children}</kbd>;
}

export function IllustrativeNote() {
  return (
    <div role="note" className="flex items-center gap-2 rounded-md border border-dashed border-line bg-surface-2 px-3 py-1.5 text-[12px] text-text-2">
      <Info size={14} aria-hidden />
      Prototype. All names, companies and figures on this screen are illustrative, not real student data.
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-text-2">{children}</div>;
}

// ---------------------------------------------------------------- premium layout primitives (portal revision 2)

/** Page title block: eyebrow, large display title, one-line description, actions. */
export function PageHeader({ eyebrow, title, description, actions, accentVar }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode; accentVar?: string }) {
  return (
    <header className="mb-8 flex flex-wrap items-end gap-4">
      <div className="min-w-0 flex-1">
        {eyebrow && <div className="mb-2 text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: accentVar ? `var(${accentVar})` : 'var(--brand-text)' }}>{eyebrow}</div>}
        <h1 className="font-display text-[30px] font-semibold leading-tight tracking-tight text-text md:text-[34px]">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-text-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/** A titled section separated by space, not boxed. */
export function Section({ title, action, children, className, id }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={cx('mb-10', className)} aria-labelledby={id}>
      {title && (
        <div className="mb-4 flex items-baseline justify-between gap-3 border-b border-line pb-2.5">
          <h2 id={id} className="font-display text-[18px] font-semibold tracking-tight text-text">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export type FeatureStatus = 'live' | 'dev' | 'demo' | 'planned' | 'approval';
const STATUS_COPY: Record<FeatureStatus, [string, string]> = {
  live: ['Working', 'Works in this build'],
  dev: ['Dev service', 'Connected to development services'],
  demo: ['Demo data', 'Uses demonstration data'],
  planned: ['Not built yet', 'Not built yet: shown so you can see where it will go'],
  approval: ['Awaiting approval', 'Built, awaiting your approval'],
};
/** Honest build status for development previews. */
export function StatusTag({ status, className }: { status: FeatureStatus; className?: string }) {
  const [label, title] = STATUS_COPY[status];
  return (
    <span title={title} className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
      status === 'planned' ? 'border-dashed border-line text-muted' : status === 'demo' ? 'border-[color-mix(in_srgb,var(--gold)_55%,transparent)] text-gold-text' : status === 'approval' ? 'border-line text-info' : 'border-line text-text-2', className)}>
      {label}
    </span>
  );
}

/** Progress bar: green for completion, as the brand guide asks. */
export function Meter({ value, label, size = 'md', colorVar = '--brand-green' }: { value: number; label: string; size?: 'sm' | 'md'; colorVar?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}
      className={cx('w-full overflow-hidden rounded-full bg-surface-2', size === 'sm' ? 'h-1.5' : 'h-2')}>
      <div className="h-full rounded-full transition-[width]" style={{ width: `${v}%`, background: `var(${colorVar})` }} />
    </div>
  );
}

/**
 * Reserved space for professional photography. Shows the art direction for the photo that goes here,
 * so a placeholder never passes for final imagery. Replaced by a licensed photo once sourced.
 */
export function PhotoSlot({ brief, ratio = '16 / 10', tone = 'navy', className }: { brief: string; ratio?: string; tone?: 'navy' | 'light'; className?: string }) {
  const dark = tone === 'navy';
  return (
    <figure className={cx('relative overflow-hidden rounded-xl', dark ? 'bg-navy text-white' : 'bg-surface-2 text-text', className)} style={{ aspectRatio: ratio }}>
      <svg aria-hidden className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" viewBox="0 0 400 250">
        <defs><pattern id="jv-dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="currentColor" opacity={dark ? 0.14 : 0.18} /></pattern></defs>
        <rect width="400" height="250" fill="url(#jv-dots)" />
        <circle cx="330" cy="40" r="90" fill="none" stroke="#FFC400" strokeOpacity="0.35" strokeWidth="1.5" />
        <circle cx="330" cy="40" r="56" fill="none" stroke="#0054C7" strokeOpacity="0.6" strokeWidth="1.5" />
      </svg>
      <figcaption className="absolute inset-x-0 bottom-0 flex items-start gap-2 p-4 text-[12px] leading-snug">
        <Camera size={15} aria-hidden className="mt-0.5 shrink-0 opacity-80" />
        <span><span className="font-semibold">Photo to come.</span> <span className="opacity-80">{brief}</span></span>
      </figcaption>
    </figure>
  );
}
