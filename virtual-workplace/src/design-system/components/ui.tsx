import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Info } from 'lucide-react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ variant = 'secondary', size = 'md', icon: Icon, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; icon?: LucideIcon }) {
  return (
    <button
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
        size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3 text-[13px]',
        variant === 'primary' && 'bg-brand text-brand-ink hover:brightness-95',
        variant === 'secondary' && 'border border-line bg-surface text-text hover:bg-hover',
        variant === 'ghost' && 'text-text-2 hover:bg-hover hover:text-text',
        variant === 'danger' && 'bg-danger text-white hover:brightness-110',
        className,
      )}
    >
      {Icon && <Icon size={size === 'sm' ? 14 : 15} aria-hidden />}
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
