import { BRAND } from '../brand';
import {
  LayoutDashboard, GraduationCap, Route, PlayCircle, ClipboardList, ClipboardCheck, BarChart3,
  FlaskConical, AppWindow, ListTodo, Building2, KanbanSquare, MessagesSquare,
  FolderKanban, Award, BookMarked, BadgeCheck, UsersRound, Bot, LifeBuoy, Settings, PanelLeftClose, PanelLeftOpen, ChevronRight,
  type LucideIcon,
} from 'lucide-react';
import { cx } from '../components/ui';

/**
 * Build status shown in development previews, so unfinished features never pass for working ones.
 * live = works in this build; planned = not built yet (opens an honest placeholder page).
 */
export type NavStatus = 'live' | 'planned';
export interface NavItem { label: string; to: string; icon: LucideIcon; status?: NavStatus; count?: number; countLabel?: string }
export const NAV: { section: string; items: NavItem[] }[] = [
  { section: 'Learning', items: [
    { label: 'Student Dashboard', to: '/dashboard', icon: LayoutDashboard },
    { label: 'My Programmes', to: '/programmes', icon: GraduationCap },
    { label: 'Learning Path', to: '/learning', icon: Route },
    { label: 'Lecture Materials', to: '/lectures', icon: PlayCircle },
    { label: 'Assignments', to: '/assignments', icon: ClipboardList, status: 'planned' },
    { label: 'Assessments', to: '/assessments', icon: ClipboardCheck, status: 'planned' },
    { label: 'Progress & Reports', to: '/progress', icon: BarChart3, status: 'planned' },
  ] },
  { section: 'Workplace', items: [
    { label: 'Simulation Lab', to: '/lab', icon: FlaskConical },
    { label: 'My Applications', to: '/catalogue', icon: AppWindow },
    { label: 'Workplace Tasks', to: '/tasks', icon: ListTodo, status: 'planned' },
    { label: 'Virtual Companies', to: '/companies', icon: Building2, status: 'planned' },
    { label: 'Projects', to: '/projects', icon: KanbanSquare, status: 'planned' },
    { label: 'Team Communication', to: '/team', icon: MessagesSquare, status: 'planned' },
  ] },
  { section: 'Career Development', items: [
    { label: 'Achievements', to: '/achievements', icon: BadgeCheck },
    { label: 'Competencies', to: '/achievements/competencies', icon: Award },
    { label: 'Portfolio', to: '/achievements/portfolio', icon: FolderKanban },
    { label: 'Career Resources', to: '/career', icon: BookMarked, status: 'planned' },
    { label: 'Community', to: '/community', icon: UsersRound },
  ] },
  { section: 'Support', items: [
    { label: 'JOVLIS AI Assistant', to: '/assistant', icon: Bot, status: 'planned' },
    { label: 'Help Centre', to: '/help', icon: LifeBuoy, status: 'planned' },
    { label: 'Settings', to: '/settings', icon: Settings, status: 'planned' },
  ] },
];

/** The most specific nav item matching the route (so /achievements/portfolio lights Portfolio, not Achievements). */
export function activeNav(route: string): NavItem | undefined {
  return NAV.flatMap((g) => g.items)
    .filter((it) => route === it.to || (it.to !== '/dashboard' && route.startsWith(it.to + '/')))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

export function Sidebar({ route, go, collapsed, onToggle, footer, closed = [], onToggleGroup }: {
  route: string; go: (to: string) => void; collapsed: boolean; onToggle: () => void; footer: React.ReactNode;
  closed?: string[]; onToggleGroup?: (section: string) => void;
}) {
  const current = activeNav(route);
  return (
    <nav aria-label="Main" className={cx('flex h-full shrink-0 flex-col border-r border-line bg-sidebar transition-[width]', collapsed ? 'w-[68px]' : 'w-[248px]')}>
      <div className={cx('flex h-16 items-center gap-2 border-b border-line', collapsed ? 'justify-center px-2' : 'px-4')}>
        <Logo compact={collapsed} />
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto pb-3">
        {NAV.map((group) => {
          const open = collapsed || !closed.includes(group.section) || group.items.includes(current!);
          const id = `nav-${group.section.replace(/\W+/g, '-').toLowerCase()}`;
          return (
            <div key={group.section} className="mt-2">
              {collapsed ? <div className="mx-3 mb-2 mt-3 border-t border-line" aria-hidden /> : (
                <button onClick={() => onToggleGroup?.(group.section)} aria-expanded={open} aria-controls={id}
                  className="flex w-full items-center gap-1 px-4 pb-1.5 pt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-text-2 hover:text-text">
                  <ChevronRight size={12} aria-hidden className={cx('transition-transform', open && 'rotate-90')} />
                  {group.section}
                </button>
              )}
              {open && (
                <ul id={id} className="space-y-0.5 px-2.5">
                  {group.items.map((it) => {
                    const active = it === current;
                    const planned = it.status === 'planned';
                    return (
                      <li key={it.to + it.label}>
                        <a
                          href={'#' + it.to}
                          onClick={(e) => { e.preventDefault(); go(it.to); }}
                          aria-current={active ? 'page' : undefined}
                          title={collapsed ? it.label + (planned ? ' (not built yet)' : '') : undefined}
                          className={cx(
                            'group relative flex h-9 items-center gap-3 rounded-lg text-[14px] transition-colors',
                            collapsed ? 'justify-center px-0' : 'px-3',
                            active ? 'bg-hover font-medium text-text' : planned ? 'text-muted hover:bg-hover hover:text-text-2' : 'text-text-2 hover:bg-hover hover:text-text',
                          )}
                        >
                          {active && <span aria-hidden className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-brand" />}
                          <it.icon size={17} aria-hidden />
                          {!collapsed && <span className="flex-1 truncate">{it.label}</span>}
                          {!collapsed && planned && <span className="rounded border border-line px-1.5 text-[10px] font-medium uppercase tracking-wide text-muted">Soon</span>}
                          {it.count ? (
                            <span aria-label={`${it.count} ${it.countLabel}`}
                              className={cx('grid min-w-[18px] place-items-center rounded-full bg-surface-2 px-1 text-[11px] font-semibold text-text', collapsed && 'absolute -right-0.5 -top-0.5 min-w-[16px] bg-brand text-brand-ink')}>
                              {it.count}
                            </span>
                          ) : null}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      <div className="border-t border-line p-2.5">
        {footer}
        <button
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className={cx('mt-1 flex h-9 w-full items-center gap-2 rounded-lg px-3 text-[13px] text-text-2 hover:bg-hover hover:text-text', collapsed && 'justify-center px-0')}
        >
          {collapsed ? <PanelLeftOpen size={17} aria-hidden /> : <><PanelLeftClose size={17} aria-hidden /> Collapse</>}
        </button>
      </div>
    </nav>
  );
}

/**
 * Official JOVLIS logo, used unaltered (see design-system/brand.ts). In dark mode it sits on a white
 * logo plate so the blue lettering stays legible; the logo pixels themselves are never changed.
 */
export function Logo({ compact, subtitle = 'Student Portal' }: { compact?: boolean; subtitle?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="grid shrink-0 place-items-center rounded-md dark:bg-white dark:p-0.5">
        <img src={BRAND.fullColour.src} alt="JOVLIS School of Technology & Digital Careers" width={44} height={44}
          className="size-11 object-contain" decoding="async" />
      </span>
      {!compact && (
        <div className="leading-tight">
          <div className="font-display text-[15px] font-bold tracking-tight text-text">JOVLIS</div>
          <div className="text-[11.5px] text-text-2">{subtitle}</div>
        </div>
      )}
    </div>
  );
}
