/** Small building blocks shared by the workplace applications. */
import { useEffect, useRef, type ReactNode, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, X, type LucideIcon } from 'lucide-react';
import { cx } from '../design-system/components/ui';
import { useWorkplace } from './context';
import { initials, personByEmail } from './model';

export { cx };

export function Avatar({ email, name, size = 28 }: { email?: string; name?: string; size?: number }) {
  const p = email ? personByEmail(email) : undefined;
  const n = name ?? p?.name ?? email ?? '?';
  return (
    <span aria-hidden className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.38, background: p?.colour ?? '#475569' }}>{initials(n)}</span>
  );
}

/** Two-pane application frame: a left rail and a main area, full height of the Lab content area. */
export function AppFrame({ rail, children, label, accent = 'var(--brand)' }: { rail?: ReactNode; children: ReactNode; label: string; accent?: string }) {
  return (
    <div className="flex h-full min-h-0 overflow-hidden" aria-label={label} role="region" style={{ ['--app' as string]: accent }}>
      {rail && <aside className="scroll-thin hidden w-56 shrink-0 flex-col overflow-y-auto border-r border-line bg-surface md:flex">{rail}</aside>}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-bg">{children}</div>
    </div>
  );
}

export function RailItem({ icon: Icon, label, active, count, onClick, colour }: { icon?: LucideIcon; label: string; active?: boolean; count?: number | string; onClick: () => void; colour?: string }) {
  return (
    <button onClick={onClick} aria-current={active ? 'page' : undefined}
      className={cx('flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px]', active ? 'bg-hover font-semibold text-text' : 'text-text-2 hover:bg-hover hover:text-text')}>
      {Icon ? <Icon size={15} aria-hidden style={colour ? { color: colour } : undefined} /> : colour ? <span aria-hidden className="size-2.5 rounded-sm" style={{ background: colour }} /> : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && count !== 0 && <span className="text-[11.5px] tabular-nums text-text-2">{count}</span>}
    </button>
  );
}
export const RailLabel = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="flex items-center px-2.5 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.08em] text-text-2"><span className="flex-1">{children}</span>{action}</div>
);

export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2', className)}>{children}</div>;
}

export function IconBtn({ icon: Icon, label, onClick, active, disabled, className }: { icon: LucideIcon; label: string; onClick?: () => void; active?: boolean; disabled?: boolean; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active}
      className={cx('grid size-8 place-items-center rounded-md text-text-2 hover:bg-hover hover:text-text disabled:opacity-40', active && 'bg-hover text-text', className)}>
      <Icon size={16} aria-hidden />
    </button>
  );
}

export function Search({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <label className={cx('relative block', className)}>
      <span className="sr-only">{placeholder}</span>
      <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 fill-none stroke-current text-text-2" strokeWidth={2}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="h-8 w-full rounded-md border border-line bg-surface-2 pl-8 pr-2 text-[13px] outline-none focus:border-brand" />
    </label>
  );
}

const fieldCls = 'w-full rounded-md border border-line bg-surface px-2.5 text-[13px] text-text outline-none focus:border-brand disabled:opacity-60';
export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: string; error?: string | null }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-text-2">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[11.5px] text-text-2">{hint}</span>}
      {error && <span role="alert" className="mt-1 block text-[11.5px] text-danger-text">{error}</span>}
    </label>
  );
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(fieldCls, 'h-9', p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(fieldCls, 'h-9', p.className)} />;
export const TextArea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(fieldCls, 'py-2', p.className)} />;

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={cx('flex max-h-[90vh] w-full flex-col rounded-xl border border-line bg-surface shadow-pop', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <header className="flex items-center gap-2 border-b border-line px-4 py-3">
          <h2 className="flex-1 text-[15px] font-semibold">{title}</h2>
          <IconBtn icon={X} label="Close" onClick={onClose} />
        </header>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function Empty({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div className="max-w-sm">
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-surface-2 text-text-2"><Icon size={22} aria-hidden /></span>
        <div className="text-[14.5px] font-semibold">{title}</div>
        {body && <p className="mt-1 text-[13px] text-text-2">{body}</p>}
        {action && <div className="mt-4">{action}</div>}
      </div>
    </div>
  );
}

/** Save state and errors from the shared store, shown in every app header. */
export function SaveState() {
  const ws = useWorkplace();
  if (ws.error) return null;
  if (ws.saving > 0) return <span className="inline-flex items-center gap-1 text-[12px] text-text-2" role="status"><Loader2 size={13} className="animate-spin" aria-hidden />Saving…</span>;
  if (ws.lastSavedAt) return <span className="inline-flex items-center gap-1 text-[12px] text-text-2" role="status"><CheckCircle2 size={13} aria-hidden className="text-success" />Saved {ws.backend.kind === 'supabase' ? 'to your workspace' : 'in this browser'}</span>;
  return null;
}
export function ErrorBar() {
  const ws = useWorkplace();
  if (!ws.error) return null;
  const Icon = ws.error.reason === 'network' ? CloudOff : AlertTriangle;
  return (
    <div role="alert" className="flex items-center gap-2 border-b border-[color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-4 py-2 text-[13px]">
      <Icon size={15} aria-hidden className="text-danger-text" />
      <span className="flex-1">{ws.error.message} Your change was undone so nothing is half-saved.</span>
      <button onClick={() => ws.clearError()} className="rounded px-2 py-0.5 text-[12px] font-medium hover:bg-hover">Dismiss</button>
    </div>
  );
}

export function Pill({ children, colour, className }: { children: ReactNode; colour?: string; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] font-medium', className)}
    style={colour ? { borderColor: `color-mix(in srgb, ${colour} 45%, transparent)`, background: `color-mix(in srgb, ${colour} 12%, transparent)` } : undefined}>{children}</span>;
}

/** Downloads text as a file (exports). Nothing leaves the browser. */
export function download(name: string, content: string, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function toCsv(rows: (string | number | null | undefined)[][]) {
  return rows.map((r) => r.map((v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n') + '\n';
}
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}
