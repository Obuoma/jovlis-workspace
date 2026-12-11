import {
  LayoutDashboard, GraduationCap, Route, PlayCircle, ClipboardList, ClipboardCheck, BarChart3,
  FlaskConical, AppWindow, ListTodo, Building2, KanbanSquare, MessagesSquare,
  FolderKanban, Award, BookMarked, BadgeCheck, UsersRound, Bot, LifeBuoy, Settings, PanelLeftClose, PanelLeftOpen,
  type LucideIcon,
} from 'lucide-react';
import { cx, SectionLabel } from '../components/ui';

export interface NavItem { label: string; to: string; icon: LucideIcon; count?: number; countLabel?: string }
export const NAV: { section: string; items: NavItem[] }[] = [
  { section: 'Learning', items: [
    { label: 'Student Dashboard', to: '/dashboard', icon: LayoutDashboard },
    { label: 'My Programmes', to: '/programmes', icon: GraduationCap },
    { label: 'Learning Path', to: '/learning', icon: Route },
    { label: 'Lecture Materials', to: '/lectures', icon: PlayCircle },
    { label: 'Assignments', to: '/assignments', icon: ClipboardList },
    { label: 'Assessments', to: '/assessments', icon: ClipboardCheck },
    { label: 'Progress & Reports', to: '/progress', icon: BarChart3 },
  ] },
  { section: 'Workplace', items: [
    { label: 'Simulation Lab', to: '/lab', icon: FlaskConical },
    { label: 'My Applications', to: '/catalogue', icon: AppWindow },
    { label: 'Workplace Tasks', to: '/tasks', icon: ListTodo },
    { label: 'Virtual Companies', to: '/companies', icon: Building2 },
    { label: 'Projects', to: '/projects', icon: KanbanSquare },
    { label: 'Team Communication', to: '/team', icon: MessagesSquare },
  ] },
  { section: 'Career Development', items: [
    { label: 'Portfolio', to: '/portfolio', icon: FolderKanban },
    { label: 'Competencies', to: '/competencies', icon: Award },
    { label: 'Career Resources', to: '/career', icon: BookMarked },
    { label: 'Certificates & Badges', to: '/certificates', icon: BadgeCheck },
    { label: 'Community', to: '/community', icon: UsersRound },
  ] },
  { section: 'Support', items: [
    { label: 'JOVLIS AI Assistant', to: '/assistant', icon: Bot },
    { label: 'Help Centre', to: '/help', icon: LifeBuoy },
    { label: 'Settings', to: '/settings', icon: Settings },
  ] },
];

export function Sidebar({ route, go, collapsed, onToggle, footer }: { route: string; go: (to: string) => void; collapsed: boolean; onToggle: () => void; footer: React.ReactNode }) {
  return (
    <nav aria-label="Main" className={cx('flex h-full shrink-0 flex-col border-r border-line bg-sidebar transition-[width]', collapsed ? 'w-16' : 'w-[232px]')}>
      <div className={cx('flex h-14 items-center gap-2 border-b border-line', collapsed ? 'justify-center px-2' : 'px-4')}>
        <Logo compact={collapsed} />
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto pb-2">
        {NAV.map((group) => (
          <div key={group.section}>
            {collapsed ? <div className="mx-3 mt-3 border-t border-line" aria-hidden /> : <SectionLabel>{group.section}</SectionLabel>}
            <ul className="space-y-0.5 px-2">
              {group.items.map((it) => {
                const active = route === it.to || (it.to !== '/dashboard' && route.startsWith(it.to + '/'));
                return (
                  <li key={it.to + it.label}>
                    <a
                      href={'#' + it.to}
                      onClick={(e) => { e.preventDefault(); go(it.to); }}
                      aria-current={active ? 'page' : undefined}
                      title={collapsed ? it.label : undefined}
                      className={cx(
                        'group relative flex h-8 items-center gap-2.5 rounded-md text-[13px] transition-colors',
                        collapsed ? 'justify-center px-0' : 'px-2.5',
                        active ? 'bg-hover font-medium text-text' : 'text-text-2 hover:bg-hover hover:text-text',
                      )}
                    >
                      {active && <span aria-hidden className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-brand" />}
                      <it.icon size={16} aria-hidden />
                      {!collapsed && <span className="flex-1 truncate">{it.label}</span>}
                      {it.count ? (
                        <span
                          aria-label={`${it.count} ${it.countLabel}`}
                          className={cx('grid min-w-[18px] place-items-center rounded-full bg-surface-2 px-1 text-[11px] font-semibold text-text', collapsed && 'absolute -right-0.5 -top-0.5 min-w-[16px] bg-brand text-brand-ink')}
                        >
                          {it.count}
                        </span>
                      ) : null}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line p-2">
        {footer}
        <button
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className={cx('mt-1 flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-[12px] text-text-2 hover:bg-hover hover:text-text', collapsed && 'justify-center px-0')}
        >
          {collapsed ? <PanelLeftOpen size={16} aria-hidden /> : <><PanelLeftClose size={16} aria-hidden /> Collapse</>}
        </button>
      </div>
    </nav>
  );
}

/**
 * Text wordmark PLACEHOLDER. The official JOVLIS logo (blue and gold emblem, gold star, open book, green
 * school name) must be used unaltered and must not be redrawn here. Copies are published on the existing
 * sites (portal.jovlis.org/logo.webp and the jovlis.org header image); the master files with light and dark
 * variants have been requested from JOVLIS. Until they arrive this placeholder stays.
 */
export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2" aria-label="JOVLIS Virtual Workplace">
      <div aria-hidden className="grid size-7 place-items-center rounded-md border border-dashed border-line text-[10px] font-bold text-text-2" title="Official logo goes here">J</div>
      {!compact && (
        <div className="leading-tight">
          <div className="font-display text-[14px] font-bold tracking-tight">JOVLIS</div>
          <div className="text-[10.5px] text-text-2">Virtual Workplace</div>
        </div>
      )}
    </div>
  );
}
