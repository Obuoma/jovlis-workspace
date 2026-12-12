import { Command } from 'cmdk';
import { useEffect } from 'react';
import { NAV } from './Sidebar';
import { usePreferences } from '../theme';

export interface PaletteAction { id: string; label: string; group: string; run: () => void; hint?: string }

/** Ctrl/Cmd+K. Lists only destinations and actions the student can use; locked apps are not offered. */
export function CommandPalette({ open, onOpenChange, go, extra = [] }: { open: boolean; onOpenChange: (v: boolean) => void; go: (to: string) => void; extra?: PaletteAction[] }) {
  const { setPref } = usePreferences();
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); onOpenChange(!open); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open, onOpenChange]);
  const run = (fn: () => void) => { fn(); onOpenChange(false); };
  return (
    <Command.Dialog open={open} onOpenChange={onOpenChange} label="Command palette"
      overlayClassName="fixed inset-0 z-40 bg-black/40"
      contentClassName="fixed left-1/2 top-[12vh] z-50 w-[min(640px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-elevated shadow-pop">
      <Command.Input placeholder="Search pages, apps and actions…" className="h-12 w-full border-b border-line bg-transparent px-4 text-[14px] text-text outline-none placeholder:text-text-2" />
      <Command.List className="scroll-thin max-h-[360px] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-6 text-center text-[13px] text-text-2">No results. Try another word.</Command.Empty>
        {extra.length > 0 && (
          <Command.Group heading="Actions" className="text-[11px] text-text-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
            {extra.map((a) => <Item key={a.id} onSelect={() => run(a.run)} label={a.label} hint={a.hint} />)}
          </Command.Group>
        )}
        {NAV.map((g) => (
          <Command.Group key={g.section} heading={g.section} className="text-[11px] text-text-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
            {g.items.map((it) => <Item key={it.to} onSelect={() => run(() => go(it.to))} label={it.label} />)}
          </Command.Group>
        ))}
        <Command.Group heading="Preferences" className="text-[11px] text-text-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
          <Item label="Switch to light theme" onSelect={() => run(() => setPref('theme', 'light'))} />
          <Item label="Switch to dark theme" onSelect={() => run(() => setPref('theme', 'dark'))} />
          <Item label="Use system theme" onSelect={() => run(() => setPref('theme', 'system'))} />
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
function Item({ label, hint, onSelect }: { label: string; hint?: string; onSelect: () => void }) {
  return (
    <Command.Item onSelect={onSelect} className="flex h-9 cursor-pointer items-center justify-between rounded-md px-2 text-[13px] text-text data-[selected=true]:bg-hover">
      <span>{label}</span>{hint && <span className="text-[12px] text-text-2">{hint}</span>}
    </Command.Item>
  );
}
