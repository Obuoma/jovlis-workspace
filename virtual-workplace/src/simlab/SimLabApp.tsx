/**
 * JOVLIS Simulation Lab: the standalone virtual workplace (master prompt, 11 Dec 2026).
 * Opens on its own page, separate from the Student Portal. Every access decision comes from the
 * lab API (server rules in the connected build, the same rules in the offline mock). The
 * Administrator Preview is granted by that API only to administrators; students never see it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight, Bell, ChevronDown, ClipboardCheck, FileStack, FlaskConical, FolderKanban,
  Gauge, GraduationCap, LayoutGrid, ListTodo, Lock, MessagesSquare, Moon, PanelLeftClose, PanelLeftOpen, PanelRightClose,
  PanelRightOpen, Play, RotateCcw, Target, Search, Settings, ShieldCheck, Sun, Trophy, UserRound, X, Award, Compass,
} from 'lucide-react';
import { useLab } from '../lab/LabContext';
import type { Dashboard, PracticeMode } from '../lab/api';
import { levelName, LEVEL_NAMES } from '../lab/curriculum';
import { usePreferences } from '../design-system/theme';
import { Button, Card, cx } from '../design-system/components/ui';
import { Logo } from '../design-system/shell/Sidebar';
import { PLANS, PROGRAMMES, programme as progOf, type PlanCode, type ProgrammeCode } from '../prototype/registry';
import { CrmPractice } from '../prototype/pages/CrmPractice';
import { useHashRoute } from '../prototype/router';
import { signOut, setNotice } from './auth/session';
import { WORKSPACES, STAGES, statusLabel, type LabApp } from './workspaces';
import { PORTAL_URL } from './links';
import { WorkplaceProvider } from '../workplace/context';
import { WorkplaceAppHost, APP_TITLES } from '../workplace/AppHost';
import { Launcher } from '../workplace/Launcher';
import { VaWorkspace } from '../workplace/VaWorkspace';
import { WorkplaceAssistant } from '../workplace/Assistant';
import { setOpener } from '../workplace/nav';
import { appRouteKey } from '../workplace/catalog';
import { ScenarioCentre, SimBar } from '../sim/ui/Scenarios';
import { DatasetRegistry, EnvPage, MySafetyEvents, SafetyQueue, useEnvAccess } from '../safety/ui';
import { OriginalSimulation } from './OriginalSimulation';
import type { EnvKey } from '../workplace/store';

// ------------------------------------------------------------------ preview state
export type PreviewMode = 'admin' | 'student';
export interface LabPreview { mode: PreviewMode; plan: PlanCode; programmes: ProgrammeCode[]; programme: ProgrammeCode; level: number }
const KEY = 'jovlis.labPreview';
const DEFAULT: LabPreview = { mode: 'admin', plan: 'starter', programmes: ['CR'], programme: 'CR', level: 1 };
const CODES = PROGRAMMES.map((p) => p.code);
export function loadPreview(): LabPreview {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!v) return DEFAULT;
    const out: LabPreview = {
      mode: v.mode === 'student' ? 'student' : 'admin',
      plan: v.plan in PLANS ? v.plan : 'starter',
      programmes: Array.isArray(v.programmes) ? v.programmes.filter((c: string) => CODES.includes(c as ProgrammeCode)).slice(0, 5) : ['CR'],
      programme: CODES.includes(v.programme) ? v.programme : 'CR',
      level: Math.min(5, Math.max(1, Number(v.level) || 1)),
    };
    // A saved level above the saved package (from older versions) moves the package up to match.
    if (PLANS[out.plan].level < out.level) out.plan = (Object.keys(PLANS) as PlanCode[]).find((k) => PLANS[k].level >= out.level) ?? out.plan;
    return out;
  } catch { return DEFAULT; }
}

/** What the student (or the previewed package) can reach in one programme. */
export function access(p: LabPreview, code: ProgrammeCode): { maxLevel: number; why: string | null } {
  if (p.mode === 'admin') return { maxLevel: 5, why: null };
  const plan = PLANS[p.plan];
  const inPlan = plan.programmes >= 5 || p.programmes.slice(0, plan.programmes).includes(code);
  if (!inPlan) return { maxLevel: 0, why: `${plan.name} includes ${plan.programmes === 1 ? 'one selected programme' : `${plan.programmes} selected programmes`}. ${progOf(code).name} is not one of them.` };
  return { maxLevel: plan.level, why: null };
}

const MODE_COPY: Record<PracticeMode, [string, string]> = {
  guided: ['Guided Practice', 'Step-by-step instructions, hints and immediate feedback.'],
  free: ['Free Practice', 'Use unlocked applications freely. Unlimited attempts and resets.'],
  workplace: ['Workplace Simulation', 'Realistic responsibilities. Solutions are not revealed.'],
  assessment: ['Assessment Mode', 'Graded tasks with fixed data and rubrics. AI help is restricted.'],
};

// ------------------------------------------------------------------ app
/** The Lab with the shared workplace store (records persist per student on the server, or offline in this browser). */
export function SimLabApp() {
  return <WorkplaceProvider><SimLabShell /></WorkplaceProvider>;
}

function SimLabShell() {
  const api = useLab();
  const [route, go] = useHashRoute();
  const r = route === '/dashboard' ? '/' : route;
  const [preview, setPreviewState] = useState<LabPreview>(loadPreview);
  const [isAdmin, setIsAdmin] = useState(false);
  const [rev, setRev] = useState(0);
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [side, setSide] = useState(() => localStorage.getItem('jovlis.labSide') !== 'closed');
  const [assistant, setAssistant] = useState(() => localStorage.getItem('jovlis.labAssistant') === 'open');
  const [tabs, setTabs] = useState<string[]>([]);

  // Administrator status comes from the server (or the offline mock), never from this page.
  useEffect(() => { let live = true; api.previewStatus().then((r) => { if (live) setIsAdmin(r.ok && r.is_admin); }); return () => { live = false; }; }, [api]);

  // Apply the preview through the API: it is the server, not this page, that unlocks or refuses.
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(preview));
    let live = true;
    const apply = isAdmin
      ? api.setPreview(preview.mode, preview.mode === 'student' ? preview.plan : null, preview.mode === 'student' ? preview.programmes : [])
      : Promise.resolve(null);
    apply.then(() => { if (live) setRev((n) => n + 1); });
    return () => { live = false; };
  }, [api, isAdmin, preview]);
  useEffect(() => { let live = true; api.dashboard().then((d) => { if (live && d.ok) setDash(d); }); return () => { live = false; }; }, [api, rev, route]);
  useEffect(() => { localStorage.setItem('jovlis.labSide', side ? 'open' : 'closed'); }, [side]);
  useEffect(() => { localStorage.setItem('jovlis.labAssistant', assistant ? 'open' : 'closed'); }, [assistant]);

  // Level and package stay in step: picking a level above the package moves to the smallest package that includes it,
  // and picking a package below the level brings the level down to what that package includes.
  const setPreview = (patch: Partial<LabPreview>) => setPreviewState((p) => {
    const next = { ...p, ...patch };
    if (patch.level !== undefined && PLANS[next.plan].level < next.level) {
      const fit = (Object.keys(PLANS) as PlanCode[]).filter((k) => PLANS[k].level >= next.level).sort((x, y) => PLANS[x].level - PLANS[y].level)[0];
      if (fit) next.plan = fit;
    } else if (patch.plan !== undefined && PLANS[next.plan].level < next.level) {
      next.level = PLANS[next.plan].level;
    }
    return next;
  });
  // A student never gets preview powers: their view is built from their own subscription as the server reports it.
  const own: LabPreview = {
    mode: 'student', programme: preview.programme, level: preview.level,
    plan: ((dash?.subscription?.plan ?? 'starter') in PLANS ? dash?.subscription?.plan ?? 'starter' : 'starter') as PlanCode,
    programmes: (dash?.entitlements.map((e) => e.programme) ?? []).filter((c): c is ProgrammeCode => CODES.includes(c as ProgrammeCode)),
  };
  if (!isAdmin) own.plan = own.programmes.length >= 5 ? 'mastery' : own.plan;
  const view = isAdmin ? preview : own;
  const code = view.programme;
  const ws = WORKSPACES[code];
  const acc = access(view, code);
  const level = view.mode === 'admin' ? view.level : isAdmin ? Math.min(view.level, Math.max(acc.maxLevel, 1)) : Math.max(acc.maxLevel, 1);

  // Applications open in tabs and stay mounted, so switching never loses work.
  const appRoute = r.startsWith('/practice/') || r.startsWith('/app/') ? r : null;
  const workApp = r.startsWith('/app/') ? appRouteKey(r) : null;
  const simPage = r === '/env/simulation' || r === '/simulation';
  // While a shift is open the Lab sidebar folds away to give the workplace the room; it comes back after Clock out.
  const foldedForShift = useRef(false);
  const onSimScreen = (screen: string) => {
    if (screen === 'ws') { setSide((open) => { if (open) foldedForShift.current = true; return false; }); }
    else if (foldedForShift.current) { foldedForShift.current = false; setSide(true); }
  };
  // Other applications open apps through the shared opener (e.g. Mail -> Calendar -> Documents).
  useEffect(() => { setOpener((app) => go(`/app/${app}`)); }, [go]);
  useEffect(() => { if (appRoute) setTabs((t) => (t.includes(appRoute) ? t : [...t, appRoute])); }, [appRoute]);
  const closeTab = (t: string) => { setTabs((ts) => ts.filter((x) => x !== t)); if (r === t) go('/'); };

  let title = 'Workspace overview';
  let page: ReactNode = null;
  if (r === '/' ) page = code === 'VA' ? <VaWorkspace studentName={dash?.student_name} /> : <Overview preview={view} level={level} dash={dash} go={go} isAdmin={isAdmin} />;
  else if (r === '/apps') { title = 'My applications'; page = <Launcher code={code} isAdmin={isAdmin} level={level} adminView={view.mode === 'admin'} go={go} />; }
  else if (r.startsWith('/mode/')) {
    const m = r.slice(6) as PracticeMode;
    title = MODE_COPY[m]?.[0] ?? 'Practice';
    page = <ModePage mode={m} preview={view} level={level} go={go} />;
  } else if (r === '/env/simulation' || r === '/simulation') {
    title = 'Simulation Lab';
    page = <SimulationLab view={view} dash={dash} isAdmin={isAdmin} onScreen={onSimScreen} />;
  } else if (r.startsWith('/env/') && ['learning', 'simulation', 'project', 'assessment'].includes(r.slice(5))) {
    const e = r.slice(5) as EnvKey;
    title = NAV.flatMap((g) => g.items).find((i) => i.to === r)?.label ?? 'Environment';
    page = <EnvPage env={e} isAdmin={isAdmin} />;
  } else if (r === '/safety') { title = 'Data safety'; page = <MySafetyEvents />; }
  else if (r === '/admin/safety' && isAdmin) { title = 'Safety review'; page = <SafetyQueue />; }
  else if (r === '/admin/datasets' && isAdmin) { title = 'Approved datasets'; page = <DatasetRegistry />; }
  else if (r === '/performance') { title = 'Performance'; page = <Performance dash={dash} />; }
  else if (r === '/competencies') { title = 'Competencies'; page = <Competencies dash={dash} />; }
  else if (r === '/status') { title = 'Implementation status'; page = <StatusMatrix />; }
  else if (r === '/scenarios') { title = 'Scenarios'; page = <ScenarioCentre isAdmin={isAdmin && view.mode === 'admin'} />; }
  else if (!appRoute) { title = NAV.flatMap((g) => g.items).find((i) => i.to === r)?.label ?? 'Simulation Lab'; page = <Planned title={title} />; }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-bg text-text" style={{ ['--ws' as string]: ws.accent }}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <TopNav preview={view} level={level} dash={dash} onProgramme={(c) => setPreview({ programme: c })} assistant={assistant} onAssistant={() => setAssistant((v) => !v)} />
      {isAdmin && <PreviewBar preview={preview} setPreview={setPreview} />}
      <div className="flex min-h-0 flex-1">
        <LabSidebar open={side} onToggle={() => setSide((v) => !v)} route={r.startsWith('/practice/') ? '/apps' : r} go={go} admin={isAdmin && view.mode === 'admin'} />
        <div className="flex min-w-0 flex-1 flex-col">
          <nav aria-label="Simulation Lab (mobile)" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-surface px-2 py-1.5 md:hidden">
            {navFor(isAdmin && view.mode === 'admin').flatMap((g) => g.items).filter((i) => !i.planned).map((i) => (
              <button key={i.label} onClick={() => go(i.to)} aria-current={r === i.to ? 'page' : undefined}
                className={cx('shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[13px]', r === i.to ? 'bg-hover font-semibold' : 'text-text-2')}>{i.label}</button>
            ))}
          </nav>
          <SimBar />
          {tabs.length > 0 && <TabStrip tabs={tabs} current={r} go={go} onClose={closeTab} />}
          <main id="main" tabIndex={-1} className={cx('scroll-thin min-h-0 flex-1', workApp || simPage ? 'overflow-hidden' : 'overflow-y-auto px-4 py-6 md:px-8 md:py-7')}>
            {!appRoute && <h1 className="sr-only">{title}</h1>}
            {api.kind === 'mock' && !workApp && !simPage && (
              <p role="note" className="mx-auto mb-5 max-w-6xl rounded-lg border border-[color-mix(in_srgb,var(--gold)_55%,transparent)] bg-[color-mix(in_srgb,var(--gold)_10%,transparent)] px-4 py-2 text-[12.5px]">
                <strong>Demonstration data.</strong> This preview runs offline with fictional people and companies. Workplace applications and scenarios keep your work in this browser; only the short "classify a new enquiry" CRM exercise resets when the page is reloaded.
              </p>
            )}
            {page}
            {tabs.map((t) => (
              <div key={t} hidden={t !== r} className={t.startsWith('/app/') ? 'h-full' : undefined}>
                {t.startsWith('/app/') ? <WorkplaceAppHost appKey={appRouteKey(t)} /> : <AppFrame route={t} preview={view} go={go} />}
              </div>
            ))}
          </main>
        </div>
        {assistant && <WorkplaceAssistant appKey={workApp} assessment={r === '/mode/assessment' || r === '/env/assessment'} reviewer={isAdmin && view.mode === 'admin'} onClose={() => setAssistant(false)} />}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ top navigation
function TopNav({ preview, level, dash, onProgramme, assistant, onAssistant }: {
  preview: LabPreview; level: number; dash: Dashboard | null; onProgramme: (c: ProgrammeCode) => void; assistant: boolean; onAssistant: () => void;
}) {
  const { prefs, setPref } = usePreferences();
  const api = useLab();
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && document.documentElement.dataset.theme === 'dark');
  const p = progOf(preview.programme);
  const ws = WORKSPACES[preview.programme];
  const planName = preview.mode === 'admin' ? 'All packages' : PLANS[preview.plan].name;
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 md:px-4">
      <div className="shrink-0 sm:hidden"><Logo compact /></div>
      <div className="hidden shrink-0 sm:block"><Logo subtitle="Simulation Lab" /></div>
      <div className="mx-1 hidden h-7 w-px bg-line md:block" aria-hidden />
      <label className="sr-only" htmlFor="lab-programme">Programme</label>
      <div className="relative min-w-0">
        <span aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-2 -translate-y-1/2 rounded-full" style={{ background: ws.accent }} />
        <select id="lab-programme" value={preview.programme} onChange={(e) => onProgramme(e.target.value as ProgrammeCode)}
          className="h-9 max-w-[46vw] appearance-none truncate rounded-md border border-line bg-surface pl-6 pr-8 text-[13px] font-medium text-text sm:max-w-none">
          {PROGRAMMES.map((x) => <option key={x.code} value={x.code}>{x.workspace}</option>)}
        </select>
        <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-text-2" />
      </div>
      <div className="hidden min-w-0 max-w-[220px] flex-col leading-tight 2xl:flex">
        <span className="truncate text-[12px] text-text-2">{p.name}</span>
        <span className="truncate text-[12px] text-text-2">{ws.company}</span>
      </div>
      <div className="flex-1" />
      <button className="hidden h-9 w-52 items-center gap-2 whitespace-nowrap rounded-md border border-line bg-surface-2 px-2.5 text-[13px] text-text-2 2xl:flex" aria-label="Search (not built yet)" title="Global search is not built yet">
        <Search size={15} aria-hidden /> Search the workplace…
      </button>
      <span className="hidden items-center gap-1.5 whitespace-nowrap rounded-md border border-line px-2 py-1 text-[12px] md:inline-flex" title="Current learning level">
        <GraduationCap size={14} aria-hidden className="text-text-2" />Level {level} · {levelName(level)}
      </span>
      <span className="hidden whitespace-nowrap rounded-md border border-line px-2 py-1 text-[12px] lg:inline" title="Current subscription">{planName}</span>
      <button className="relative hidden size-9 place-items-center rounded-md text-text-2 hover:bg-hover hover:text-text sm:grid" aria-label="Notifications, none" title="Notifications (none yet)"><Bell size={16} aria-hidden /></button>
      <button onClick={() => setPref('theme', dark ? 'light' : 'dark')} className="grid size-9 shrink-0 place-items-center rounded-md text-text-2 hover:bg-hover hover:text-text" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
        {dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
      </button>
      <button onClick={onAssistant} aria-pressed={assistant} className="hidden size-9 lg:grid place-items-center rounded-md text-text-2 hover:bg-hover hover:text-text" aria-label={assistant ? 'Hide workplace assistant' : 'Show workplace assistant'}>
        {assistant ? <PanelRightClose size={16} aria-hidden /> : <PanelRightOpen size={16} aria-hidden />}
      </button>
      <span className="hidden size-8 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold sm:grid" title={dash?.student_name ?? 'Student'} aria-label={`Signed in as ${dash?.student_name ?? 'student'}`}>
        {(dash?.student_name ?? 'S').split(' ').map((w) => w[0]).join('').slice(0, 2)}
      </span>
      <a href={PORTAL_URL} target="_blank" rel="noopener" className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line px-3 text-[13px] font-medium hover:bg-hover">
        <span className="hidden xl:inline">Return to Student Portal</span><span className="hidden sm:inline xl:hidden">Student Portal</span><span className="sm:hidden">Portal</span><ArrowUpRight size={14} aria-hidden />
      </a>
      {api.kind === 'supabase' && (
        <button
          onClick={async () => { await signOut(); setNotice('signed-out'); window.location.replace(window.location.pathname); }}
          className="hidden h-9 shrink-0 items-center rounded-md border border-line px-3 text-[13px] font-medium hover:bg-hover sm:inline-flex"
        >
          Sign out
        </button>
      )}
    </header>
  );
}

// ------------------------------------------------------------------ administrator preview bar
function PreviewBar({ preview, setPreview }: { preview: LabPreview; setPreview: (p: Partial<LabPreview>) => void }) {
  const plan = PLANS[preview.plan];
  const togglePrg = (c: ProgrammeCode) => {
    const has = preview.programmes.includes(c);
    const next = has ? preview.programmes.filter((x) => x !== c) : [...preview.programmes, c].slice(-plan.programmes);
    setPreview({ programmes: next.length ? next : [c] });
  };
  const sel = 'h-8 rounded-md border border-white/20 bg-white/10 px-2 text-[12.5px] text-white';
  return (
    <div role="region" aria-label="Administrator preview controls" className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-black/20 bg-[#081426] px-4 py-2 text-[12.5px] text-white">
      <span className="inline-flex items-center gap-1.5 font-semibold text-[#FFC400]"><ShieldCheck size={15} aria-hidden />Administrator</span>
      <div role="radiogroup" aria-label="Preview mode" className="flex rounded-md border border-white/20 p-0.5">
        {([['admin', 'Administrator Preview'], ['student', 'Student Experience']] as const).map(([v, label]) => (
          <button key={v} role="radio" aria-checked={preview.mode === v} onClick={() => setPreview({ mode: v })}
            className={cx('rounded px-2.5 py-1', preview.mode === v ? 'bg-white font-semibold text-[#081426]' : 'text-white/80 hover:text-white')}>{label}</button>
        ))}
      </div>
      <label className="inline-flex items-center gap-1.5">Level
        <select className={sel} value={preview.level} onChange={(e) => setPreview({ level: Number(e.target.value) })}>
          {LEVEL_NAMES.map((n, i) => <option key={n} value={i + 1} className="text-black">{i + 1} · {n}</option>)}
        </select>
      </label>
      {preview.mode === 'student' && (
        <>
          <label className="inline-flex items-center gap-1.5">Package
            <select className={sel} value={preview.plan} onChange={(e) => setPreview({ plan: e.target.value as PlanCode })}>
              {(Object.keys(PLANS) as PlanCode[]).map((k) => <option key={k} value={k} className="text-black">{PLANS[k].name} · ${PLANS[k].monthlyUsd}/mo · Level{PLANS[k].level > 1 ? `s 1–${PLANS[k].level}` : ' 1'} · {PLANS[k].programmes === 5 ? 'all programmes' : `${PLANS[k].programmes} programme${PLANS[k].programmes > 1 ? 's' : ''}`}</option>)}
            </select>
          </label>
          {plan.programmes < 5 && (
            <fieldset className="inline-flex items-center gap-1">
              <legend className="sr-only">Selected programmes</legend>
              <span className="mr-1 text-white/70">Programmes ({plan.programmes})</span>
              {CODES.map((c) => (
                <button key={c} aria-pressed={preview.programmes.includes(c)} onClick={() => togglePrg(c)}
                  className={cx('rounded border px-1.5 py-0.5 text-[11.5px] font-semibold', preview.programmes.includes(c) ? 'border-[#FFC400] bg-[#FFC400] text-[#081426]' : 'border-white/25 text-white/80')}>{c}</button>
              ))}
            </fieldset>
          )}
        </>
      )}
      <span className="ml-auto text-white/70">
        {preview.mode === 'admin'
          ? 'Everything built is unlocked for you. Students never see this bar.'
          : 'You are seeing exactly what a student on this package sees.'}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ sidebar
type NavItem = { label: string; to: string; icon: typeof LayoutGrid; planned?: boolean; admin?: boolean };
const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'Workspace', items: [
    { label: 'Workspace Overview', to: '/', icon: Compass },
    { label: 'My Applications', to: '/apps', icon: LayoutGrid },
    { label: 'Scenarios', to: '/scenarios', icon: Target },
    { label: 'Assigned Tasks', to: '/app/projects', icon: ListTodo },
    { label: 'Workplace Projects', to: '/app/projects', icon: FolderKanban },
  ] },
  { group: 'Environments', items: [
    { label: 'Learning Lab', to: '/env/learning', icon: GraduationCap },
    { label: 'Simulation Lab', to: '/env/simulation', icon: FlaskConical },
    { label: 'Project Lab', to: '/env/project', icon: FolderKanban },
    { label: 'Assessment Centre', to: '/env/assessment', icon: ClipboardCheck },
  ] },
  { group: 'You', items: [
    { label: 'My Files', to: '/app/drive', icon: FileStack },
    { label: 'Team Communications', to: '/team', icon: MessagesSquare, planned: true },
    { label: 'Performance', to: '/performance', icon: Gauge },
    { label: 'Competencies', to: '/competencies', icon: Award },
    { label: 'Data Safety', to: '/safety', icon: ShieldCheck },
    { label: 'Portfolio', to: '/portfolio', icon: Trophy, planned: true },
    { label: 'Settings', to: '/settings', icon: Settings, planned: true },
  ] },
  { group: 'Administration', items: [
    { label: 'Safety Review', to: '/admin/safety', icon: ShieldCheck, admin: true },
    { label: 'Approved Datasets', to: '/admin/datasets', icon: FileStack, admin: true },
  ] },
];

/** Administration entries appear only for an administrator in the admin view; the server refuses them for everyone else anyway. */
const navFor = (admin: boolean) => NAV.map((g) => ({ ...g, items: g.items.filter((i) => admin || !i.admin) })).filter((g) => g.items.length > 0);

function LabSidebar({ open, onToggle, route, go, admin }: { open: boolean; onToggle: () => void; route: string; go: (to: string) => void; admin: boolean }) {
  return (
    <nav aria-label="Simulation Lab" className={cx('scroll-thin hidden shrink-0 flex-col overflow-y-auto border-r border-line bg-surface md:flex', open ? 'w-60' : 'w-[60px]')}>
      <div className={cx('flex items-center px-2 pt-2', open ? 'justify-end' : 'justify-center')}>
        <Button size="sm" variant="ghost" icon={open ? PanelLeftClose : PanelLeftOpen} onClick={onToggle} aria-label={open ? 'Collapse sidebar' : 'Expand sidebar'} />
      </div>
      {navFor(admin).map((g) => (
        <div key={g.group} className="px-2 pb-3">
          {open && <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-2">{g.group}</div>}
          <ul>
            {g.items.map((it) => {
              // two entries can open the same app; highlight only the first one
              const active = route === it.to && NAV.flatMap((x) => x.items).find((x) => x.to === route) === it;
              return (
                <li key={it.label}>
                  <button onClick={() => go(it.to)} aria-current={active ? 'page' : undefined} title={open ? undefined : it.label}
                    className={cx('relative flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-[13.5px]', open ? '' : 'justify-center',
                      active ? 'bg-hover font-semibold text-text' : 'text-text-2 hover:bg-hover hover:text-text')}>
                    {active && <span aria-hidden className="absolute left-0 top-1.5 h-6 w-[3px] rounded-r" style={{ background: 'var(--ws)' }} />}
                    <it.icon size={16} aria-hidden className="shrink-0" />
                    {open && <span className="min-w-0 flex-1 truncate text-left">{it.label}</span>}
                    {open && it.planned && <span className="rounded border border-dashed border-line px-1 text-[10px] text-muted">Soon</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div className="mt-auto px-2 pb-3">
        <button onClick={() => go('/status')} className={cx('flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-[12.5px] text-text-2 hover:bg-hover hover:text-text', !open && 'justify-center')} title="Implementation status">
          <ClipboardCheck size={15} aria-hidden />{open && 'Implementation status'}
        </button>
      </div>
    </nav>
  );
}

// ------------------------------------------------------------------ tabs and app frame
const tabTitle = (t: string) => (t.startsWith('/practice/crm.') ? 'CRM exercise' : t.startsWith('/app/') ? APP_TITLES[appRouteKey(t)] ?? appRouteKey(t) : t.slice(10));
function TabStrip({ tabs, current, go, onClose }: { tabs: string[]; current: string; go: (to: string) => void; onClose: (t: string) => void }) {
  return (
    <div role="tablist" aria-label="Open applications" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-surface px-3 pt-2">
      {tabs.map((t) => (
        <div key={t} className={cx('flex items-center gap-1 rounded-t-md border border-b-0 px-3 py-1.5 text-[13px]', t === current ? 'border-line bg-bg font-semibold' : 'border-transparent text-text-2')}>
          <button role="tab" aria-selected={t === current} onClick={() => go(t)}>{tabTitle(t)}</button>
          <button onClick={() => onClose(t)} aria-label={`Close ${tabTitle(t)}`} className="rounded p-0.5 text-text-2 hover:bg-hover"><X size={13} aria-hidden /></button>
        </div>
      ))}
    </div>
  );
}

function AppFrame({ route, preview, go }: { route: string; preview: LabPreview; go: (to: string) => void }) {
  const [exercise, modeQ] = route.slice(10).split('~');
  const mode = (['guided', 'free', 'workplace', 'assessment'].includes(modeQ) ? modeQ : 'guided') as PracticeMode;
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[12.5px] text-text-2">
        <span className="font-semibold text-text">JOVLIS CRM</span>
        <span>· Customer Operations Centre</span>
        <span className="rounded border border-line px-1.5 py-0.5">{preview.mode === 'admin' ? 'Administrator Preview' : 'Student Experience'}</span>
        <span className="ml-auto">Practice data only. Nothing is sent to real people.</span>
      </div>
      <CrmPractice exercise={exercise} initialMode={mode} go={(to) => (to.startsWith('/lectures') ? window.open(`${PORTAL_URL.split('#')[0]}#${to}`, '_blank', 'noopener') : go(to))} />
    </div>
  );
}

// ------------------------------------------------------------------ overview
function Overview({ preview, level, dash, go, isAdmin }: { preview: LabPreview; level: number; dash: Dashboard | null; go: (to: string) => void; isAdmin: boolean }) {
  const code = preview.programme;
  const p = progOf(code);
  const ws = WORKSPACES[code];
  const acc = access(preview, code);
  const levelApps = ws.apps.filter((a) => a.level <= level);
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <section className="relative overflow-hidden rounded-xl border border-line bg-[#081426] px-6 py-7 text-white md:px-8">
        <div aria-hidden className="absolute inset-y-0 right-0 w-1/2 opacity-[0.18]" style={{ background: `radial-gradient(circle at 80% 30%, ${ws.accent}, transparent 60%)` }} />
        <div className="relative flex flex-wrap items-end gap-6">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold uppercase tracking-[0.14em]" style={{ color: ws.accent }}>{p.name}</div>
            <h2 className="mt-1 font-display text-[30px] font-semibold leading-tight">{p.workspace}</h2>
            <p className="mt-2 max-w-xl text-[14.5px] text-white/75">{p.tagline}</p>
            <p className="mt-4 text-[13px] text-white/70">Your role: <span className="text-white">{ws.role}</span> at <span className="text-white">{ws.company}</span></p>
          </div>
          <div className="grid grid-cols-3 gap-6 text-center">
            <HeroStat label="Applications at this level" value={`${levelApps.length}`} />
            <HeroStat label="Working applications" value={`${ws.apps.filter((a) => a.open).length}`} />
            <HeroStat label="Practice sessions" value={dash ? String(dash.practice.total) : '…'} />
          </div>
        </div>
      </section>

      {acc.maxLevel === 0 && (
        <Card><div className="flex items-start gap-3"><Lock size={18} aria-hidden className="mt-0.5 text-text-2" /><div><div className="font-semibold">{isAdmin ? 'This workspace is not in the package you are previewing' : 'This workspace is not included in your plan'}</div><p className="mt-1 text-[13.5px] text-text-2">{acc.why}{isAdmin ? ' A student on this package sees this message.' : ' You can change your programmes or upgrade from your account settings in the Student Portal.'}</p></div></div></Card>
      )}

      <section aria-labelledby="ov-apps">
        <div className="mb-3 flex items-end gap-3">
          <h2 id="ov-apps" className="font-display text-[18px] font-semibold">Applications</h2>
          <button onClick={() => go('/apps')} className="ml-auto text-[13px] font-medium text-brand-text hover:underline">All applications</button>
        </div>
        <AppGrid apps={visibleApps(ws.apps, preview, level)} preview={preview} level={level} go={go} limit={8} />
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-labelledby="ov-resp">
          <h2 id="ov-resp" className="mb-3 font-display text-[18px] font-semibold">Professional responsibilities</h2>
          {preview.mode === 'student' ? (
            <Card><ul className="list-disc space-y-1 pl-5 text-[13.5px] text-text-2">{ws.responsibilities[level].map((r) => <li key={r}>{r}</li>)}</ul></Card>
          ) : (
          <ol className="space-y-2">
            {[1, 2, 3, 4, 5].map((lv) => {
              const reach = preview.mode === 'admin' || lv <= acc.maxLevel;
              return (
                <li key={lv} className={cx('rounded-lg border border-line bg-surface px-4 py-3', lv === level && 'ring-1 ring-[color:var(--ws)]')}>
                  <div className="flex items-center gap-2 text-[13px]">
                    <span className="font-semibold">Level {lv} · {levelName(lv)}</span>
                    {!reach && <span className="inline-flex items-center gap-1 text-text-2"><Lock size={12} aria-hidden />Not in package</span>}
                  </div>
                  <p className="mt-1 text-[13px] text-text-2">{ws.responsibilities[lv].join(' · ')}</p>
                </li>
              );
            })}
          </ol>
          )}
        </section>
        <aside className="space-y-6">
          <section aria-labelledby="ov-scn">
            <h2 id="ov-scn" className="mb-3 font-display text-[18px] font-semibold">Workplace scenario</h2>
            <Card>
              <div className="flex items-start gap-2"><div className="min-w-0 flex-1 text-[14px] font-semibold">{ws.scenario.title}</div><span className="rounded-full border border-dashed border-line px-2 py-0.5 text-[11px] text-muted">Not built yet</span></div>
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-[13px] text-text-2">{ws.scenario.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              <p className="mt-3 text-[12px] text-text-2">This is the required end-to-end demonstration for this workspace. It becomes runnable as its applications are built.</p>
            </Card>
          </section>
          <section aria-labelledby="ov-perf">
            <h2 id="ov-perf" className="mb-3 font-display text-[18px] font-semibold">Your performance</h2>
            <Card>
              {dash ? (
                <dl className="grid grid-cols-3 gap-3 text-center">
                  <div><dt className="text-[12px] text-text-2">Sessions</dt><dd className="font-display text-[22px] font-semibold">{dash.practice.total}</dd></div>
                  <div><dt className="text-[12px] text-text-2">Passed</dt><dd className="font-display text-[22px] font-semibold">{dash.practice.passed}</dd></div>
                  <div><dt className="text-[12px] text-text-2">Competencies</dt><dd className="font-display text-[22px] font-semibold">{dash.competencies.length}</dd></div>
                </dl>
              ) : <p className="text-[13px] text-text-2">Loading…</p>}
              <p className="mt-3 text-[12px] text-text-2">Counted from your practice records across the Lab. Programme-specific metrics arrive with each application.</p>
            </Card>
          </section>
        </aside>
      </div>
    </div>
  );
}
function HeroStat({ label, value }: { label: string; value: string }) {
  return <div><div className="font-display text-[26px] font-semibold tabular-nums">{value}</div><div className="max-w-[110px] text-[11.5px] leading-snug text-white/65">{label}</div></div>;
}

// ------------------------------------------------------------------ applications
/** Students see one flat set: the applications they use at their level (earlier levels included). Admin Preview sees all. */
function visibleApps(apps: LabApp[], preview: LabPreview, level: number): LabApp[] {
  return preview.mode === 'admin' ? apps : apps.filter((a) => a.level <= level);
}

function AppGrid({ apps, preview, level, go, limit }: { apps: LabApp[]; preview: LabPreview; level: number; go: (to: string) => void; limit?: number }) {
  const acc = access(preview, preview.programme);
  const list = limit ? [...apps].sort((a, b) => Number(!!b.open) - Number(!!a.open) || a.level - b.level).slice(0, limit) : apps;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {list.map((a) => {
        const aboveLevel = a.level > level;
        const blocked = preview.mode === 'student' && (acc.maxLevel === 0 || a.level > acc.maxLevel);
        const canOpen = !!a.open && !blocked;
        return (
          <li key={a.key} className="flex flex-col rounded-lg border border-line bg-surface p-4">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${WORKSPACES[preview.programme].accent} 18%, transparent)` }}>
                <a.icon size={19} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold leading-snug">{a.name}</div>
              </div>
            </div>
            <p className="mt-2 flex-1 text-[13px] text-text-2">{a.summary}</p>
            <div className="mt-3 flex items-center gap-2">
              <span className={cx('rounded-full border px-2 py-0.5 text-[11px]', a.open ? 'border-[color-mix(in_srgb,var(--brand-green)_60%,transparent)] text-green-text' : 'border-dashed border-line text-muted')}>
                {a.open ? 'Working' : 'Not built yet'}
              </span>
              <span className="flex-1" />
              {canOpen && <Button size="sm" variant="go" onClick={() => go(a.open!.startsWith('/app/') ? a.open! : `${a.open}~free`)}>Open</Button>}
              {a.open && blocked && <span className="inline-flex items-center gap-1 text-[12px] text-text-2"><Lock size={12} aria-hidden />{acc.maxLevel === 0 ? 'Not in package' : `Opens at Level ${a.level}`}</span>}
            </div>
            {aboveLevel && preview.mode === 'admin' && <p className="mt-2 text-[11.5px] text-text-2">Above the level you are previewing; open to you as an administrator.</p>}
          </li>
        );
      })}
    </ul>
  );
}


// ------------------------------------------------------------------ practice modes
function ModePage({ mode, preview, level, go }: { mode: PracticeMode; preview: LabPreview; level: number; go: (to: string) => void }) {
  const [label, desc] = MODE_COPY[mode] ?? ['Practice', ''];
  const ws = WORKSPACES[preview.programme];
  const runnable = visibleApps(ws.apps, preview, level).filter((a) => a.exercise);
  const acc = access(preview, preview.programme);
  const api = useLab();
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const resetAll = async () => {
    const s = await api.listContacts();
    if (!s.ok) { setResetMsg(s.error.message); return; }
    const sessions = [...new Set(s.contacts.map((c) => c.session_id).filter(Boolean))] as string[];
    let removed = 0;
    for (const id of sessions) { const r = await api.resetPractice(id); if (r.ok) removed += r.removed_contacts; }
    setResetMsg(sessions.length ? `Practice environment reset: ${removed} practice record${removed === 1 ? '' : 's'} cleared.` : 'Nothing to reset yet.');
  };
  return (
    <div className="mx-auto max-w-5xl">
      <PageTitle eyebrow={ws.code === preview.programme ? progOf(preview.programme).workspace : ''} title={label} description={desc} />
      <Card className="mb-3"><div className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1 text-[14px]"><div className="font-semibold">Scenarios in {label}</div><div className="text-[12.5px] text-text-2">Open Scenarios and choose {label} when you start one. The current mode is always shown in the bar above the applications.{mode === 'guided' ? ' Watch and Build is in the side panel.' : ''}</div></div><Button size="sm" onClick={() => go('/scenarios')}>Open Scenarios</Button></div></Card>
      {runnable.length === 0 ? (
        <Card><p className="text-[14px] text-text-2">No application in {progOf(preview.programme).workspace} is built yet, so there is nothing to launch in {label}. The CRM practice in the Customer Operations Centre is the first working slice.</p>
          <div className="mt-3"><Button size="sm" onClick={() => go('/') }>Back to overview</Button></div></Card>
      ) : (
        <ul className="space-y-3">
          {runnable.map((a) => {
            const blocked = preview.mode === 'student' && (acc.maxLevel === 0 || a.level > acc.maxLevel);
            return (
              <li key={a.key}><Card>
                <div className="flex flex-wrap items-center gap-3">
                  <a.icon size={18} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold">{a.name}: classify a new enquiry</div>
                    {preview.mode === 'admin' && level < a.level && <div className="text-[12.5px] text-text-2">Above the level you are previewing</div>}
                  </div>
                  {blocked ? <span className="inline-flex items-center gap-1 text-[12.5px] text-text-2"><Lock size={13} aria-hidden />Not available on this package</span>
                    : <Button variant="go" icon={Play} onClick={() => go(`${a.exercise}~${mode}`)}>Launch in {label}</Button>}
                </div>
              </Card></li>
            );
          })}
        </ul>
      )}
      {mode === 'workplace' && <p className="mt-4 text-[13px] text-text-2">Full workplace scenarios (fictional companies, AI colleagues, connected apps) are not built yet. Launching here runs the existing exercise with solutions hidden.</p>}
      {mode === 'assessment' && <p className="mt-4 text-[13px] text-text-2">Graded assessments with rubrics are not built yet. Launching here runs the existing exercise with its automatic checks only; it does not award a grade.</p>}
      <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-line pt-5">
        <Button icon={RotateCcw} onClick={resetAll}>Reset my practice environment</Button>
        <span className="text-[13px] text-text-2">{resetMsg ?? 'Clears your practice records. Completed lessons and earned competencies are kept.'}</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ performance, competencies
function Performance({ dash }: { dash: Dashboard | null }) {
  return (
    <div className="mx-auto max-w-4xl">
      <PageTitle title="Performance" description="Figures come from your own practice records. Nothing here is estimated." />
      {!dash ? <p className="text-text-2">Loading…</p> : (
        <div className="grid gap-4 sm:grid-cols-3">
          {[['Practice sessions', dash.practice.total], ['Submitted', dash.practice.submitted], ['Passed', dash.practice.passed]].map(([l, v]) => (
            <Card key={String(l)}><div className="text-[13px] text-text-2">{l}</div><div className="mt-1 font-display text-[30px] font-semibold tabular-nums">{v}</div></Card>
          ))}
        </div>
      )}
      <p className="mt-4 text-[13px] text-text-2">Programme metrics (response times, pipeline value, campaign results, workflow reliability) are recorded once those applications exist.</p>
    </div>
  );
}
function Competencies({ dash }: { dash: Dashboard | null }) {
  return (
    <div className="mx-auto max-w-4xl">
      <PageTitle title="Competencies" description="Competencies are recorded when you pass practical work. Provisional ones are confirmed after academic review." />
      {!dash ? <p className="text-text-2">Loading…</p> : dash.competencies.length === 0 ? <Card><p className="text-[14px] text-text-2">No competencies recorded yet.</p></Card> : (
        <ul className="space-y-2">{dash.competencies.map((c) => (
          <li key={c.key}><Card><div className="flex items-center gap-3"><Award size={18} aria-hidden className="text-gold-text" /><div className="flex-1 text-[14px] font-medium">{c.name}</div>{c.provisional && <span className="text-[12px] text-text-2">Provisional</span>}</div></Card></li>
        ))}</ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ implementation matrix
export function StatusMatrix() {
  return (
    <div className="mx-auto max-w-6xl">
      <PageTitle title="Application implementation status" description="Every application in the master prompt, with the stages it has really reached. An interface alone never counts as complete." />
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[900px] border-collapse text-[12.5px]">
          <thead className="bg-surface-2 text-left">
            <tr><th className="px-3 py-2">Application</th><th className="px-2 py-2">From level</th>{STAGES.map(([k, l]) => <th key={k} className="px-2 py-2 font-medium">{l}</th>)}<th className="px-3 py-2">Status</th></tr>
          </thead>
          <tbody>
            {PROGRAMMES.map((p) => (
              <MatrixRows key={p.code} code={p.code} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
function MatrixRows({ code }: { code: ProgrammeCode }) {
  const ws = WORKSPACES[code];
  return (
    <>
      <tr><th colSpan={STAGES.length + 3} className="border-t border-line bg-surface px-3 py-2 text-left text-[13px]"><span className="mr-2 inline-block size-2 rounded-full" style={{ background: ws.accent }} />{progOf(code).name} · {progOf(code).workspace}</th></tr>
      {ws.apps.map((a) => (
        <tr key={a.key} className="border-t border-line">
          <td className="px-3 py-1.5 font-medium">{a.name}</td>
          <td className="px-2 py-1.5 text-text-2">{a.level}</td>
          {STAGES.map(([k]) => <td key={k} className="px-2 py-1.5 text-center">{a.stages.includes(k) ? '✓' : <span className="text-muted">·</span>}</td>)}
          <td className="px-3 py-1.5 text-text-2">{a.stages.length ? (a.stages.includes('functional') ? statusLabel(a) : 'Partial (working slice)') : 'Not started'}</td>
        </tr>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ assistant, misc

function Planned({ title }: { title: string }) {
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle title={title} />
      <Card><div className="flex items-start gap-3"><UserRound size={18} aria-hidden className="mt-0.5 text-text-2" /><p className="text-[14px] text-text-2">{title} is part of a later phase and is not built yet. Nothing on this page is simulated.</p></div></Card>
    </div>
  );
}
function PageTitle({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: string }) {
  return (
    <header className="mb-6">
      {eyebrow && <div className="mb-1 text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: 'var(--ws)' }}>{eyebrow}</div>}
      <h2 className="font-display text-[26px] font-semibold tracking-tight">{title}</h2>
      {description && <p className="mt-1.5 max-w-2xl text-[14px] text-text-2">{description}</p>}
    </header>
  );
}

/** Simulation Lab entry: the original workplace preparation flow, inside the environment's server access rule. */
function SimulationLab(p: { view: LabPreview; dash: Dashboard | null; isAdmin: boolean; onScreen: (s: string) => void }) {
  const acc = useEnvAccess();
  const server = acc?.environments.find((x) => x.key === 'simulation');
  if (server && !server.allowed) {
    return (
      <div className="mx-auto max-w-2xl p-8">
        <Card><div className="flex items-start gap-3"><Lock size={18} aria-hidden className="mt-0.5 text-text-2" /><p className="text-[14px] text-text-2">The Simulation Lab is not included in your current access ({server.reason ?? 'not available'}).</p></div></Card>
      </div>
    );
  }
  return <OriginalSimulation {...p} />;
}
