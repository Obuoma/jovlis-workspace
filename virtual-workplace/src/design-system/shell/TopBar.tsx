import { Bell, Moon, Sun, Monitor, Search, PanelRight, GraduationCap, Briefcase } from 'lucide-react';
import { usePreferences } from '../theme';
import { cx, Kbd } from '../components/ui';
import { PROGRAMMES, type ProgrammeCode } from '../../prototype/registry';
import type { ThemePreference } from '../preferences';

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System default', icon: Monitor },
];

export function TopBar({ title, programme, onProgramme, onSearch, onTogglePanel, notifications }: {
  title: string; programme: ProgrammeCode; onProgramme: (p: ProgrammeCode) => void; onSearch: () => void; onTogglePanel: () => void; notifications: number;
}) {
  const { prefs, setPref } = usePreferences();
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4">
      <h1 className="font-display min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</h1>

      <label className="sr-only" htmlFor="programme-switcher">Programme</label>
      <select
        id="programme-switcher"
        value={programme}
        onChange={(e) => onProgramme(e.target.value as ProgrammeCode)}
        className="hidden h-8 rounded-md border border-line bg-surface px-2 text-[13px] text-text md:block"
      >
        {PROGRAMMES.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
      </select>

      <div role="radiogroup" aria-label="Mode" className="hidden h-8 items-center rounded-md border border-line p-0.5 lg:flex">
        {([['learning', 'Learning', GraduationCap], ['working', 'Working', Briefcase]] as const).map(([v, label, Icon]) => (
          <button key={v} role="radio" aria-checked={prefs.mode === v} onClick={() => setPref('mode', v)}
            className={cx('flex h-full items-center gap-1 rounded px-2 text-[12px]', prefs.mode === v ? 'bg-hover font-medium text-text' : 'text-text-2 hover:text-text')}>
            <Icon size={14} aria-hidden /> {label}
          </button>
        ))}
      </div>

      <button onClick={onSearch} className="flex h-8 items-center gap-2 rounded-md border border-line bg-surface-2 px-2.5 text-[13px] text-text-2 hover:text-text" aria-label="Open command palette">
        <Search size={15} aria-hidden /><span className="hidden sm:inline">Search or jump to…</span><Kbd>{mac ? '⌘' : 'Ctrl'} K</Kbd>
      </button>

      <div role="radiogroup" aria-label="Theme" className="flex h-8 items-center rounded-md border border-line p-0.5">
        {THEMES.map(({ value, label, icon: Icon }) => (
          <button key={value} role="radio" aria-checked={prefs.theme === value} aria-label={label} title={label} onClick={() => setPref('theme', value)}
            className={cx('grid h-full w-7 place-items-center rounded', prefs.theme === value ? 'bg-hover text-text' : 'text-text-2 hover:text-text')}>
            <Icon size={15} aria-hidden />
          </button>
        ))}
      </div>

      <button className="relative grid size-8 place-items-center rounded-md text-text-2 hover:bg-hover hover:text-text" aria-label={`Notifications, ${notifications} unread`}>
        <Bell size={16} aria-hidden />
        {notifications > 0 && <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-brand" />}
      </button>
      <button onClick={onTogglePanel} className="grid size-8 place-items-center rounded-md text-text-2 hover:bg-hover hover:text-text" aria-label="Toggle context panel" aria-pressed={prefs.contextPanelOpen}>
        <PanelRight size={16} aria-hidden />
      </button>
    </header>
  );
}
