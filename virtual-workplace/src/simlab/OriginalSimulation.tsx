/**
 * Simulation Lab: the ORIGINAL JOVLIS workspace simulation (repo root index.html), served at ./sim/ by
 * scripts/build-original-sim.mjs and shown here inside the Lab shell. The original code runs unchanged:
 * Workplace -> Industry -> Client country -> Scenario -> Shift -> Briefing (Tools on Your Desk) -> Clock in,
 * then the full workplace (shift clock, work queue, Manager/Goals/KPIs, Coach feed, Guide, Academy, Playbook,
 * notifications, Clock out and the shift report).
 *
 * This page only passes the learner's access to it (same origin, window.__JOVLIS_SIM_BRIDGE__) and records the
 * shift reports it posts back. Access here is user-experience gating; formal grading stays in the Assessment Centre.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { Dashboard } from '../lab/api';
import { load as loadSession } from './auth/session';
import { useWorkplace } from '../workplace/context';
import { access, type LabPreview } from './SimLabApp';
import type { ProgrammeCode } from '../prototype/registry';

/** Lab programme code -> original workspace course id. Coding Hub work is part of Business Automation & AI. */
export const SIM_COURSE: Record<ProgrammeCode, string> = { VA: 'va', SA: 'sales', DM: 'marketing', CR: 'crm', AI: 'automation' };

export interface SimBridge {
  admin: boolean;
  /** original course id -> highest original content level (1 easy, 2 medium, 3 hard, 4 AI systems; 0 = none) */
  levels: Record<string, number>;
  plan: string;
  name: string;
  user: string;
  theme: 'light' | 'dark';
  plansUrl?: string;
}

/** Lab academic level (1-5) -> highest original content level. Automation alone has the level-4 AI systems content. */
export function simLevel(course: string, labLevel: number): number {
  if (!labLevel || labLevel < 1) return 0;
  return course === 'automation' ? Math.min(4, labLevel) : Math.min(3, labLevel);
}

function hashKey(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/**
 * Administrators in the admin view: everything (unrestricted preview). Everyone else: the programmes and levels of
 * their subscription (from the server's entitlements, or the previewed package for an administrator in student view).
 */
export function buildSimBridge(o: { view: LabPreview; dash: Dashboard | null; isAdmin: boolean; userKey: string; theme: 'light' | 'dark' }): SimBridge {
  const { view, dash, isAdmin } = o;
  const admin = isAdmin && view.mode === 'admin';
  const levels: Record<string, number> = {};
  (Object.keys(SIM_COURSE) as ProgrammeCode[]).forEach((code) => {
    const course = SIM_COURSE[code];
    let lab = 0;
    if (admin) lab = 5;
    else if (isAdmin) { const a = access(view, code).maxLevel; lab = a > 0 ? Math.min(a, view.level) : 0; }
    else lab = dash?.entitlements.find((e) => e.programme === code)?.max_level ?? 0;
    const l = simLevel(course, lab);
    if (l > 0) levels[course] = l;
  });
  return {
    admin, levels,
    plan: admin ? 'admin' : (dash?.subscription?.plan ?? view.plan),
    name: dash?.student_name ?? '',
    user: o.userKey,
    theme: o.theme,
  };
}

declare global { interface Window { __JOVLIS_SIM_BRIDGE__?: SimBridge } }

interface ShiftReport {
  letter: string; overall: number; title: string; company: string; length: string; at: number;
  track?: string; caseId?: string; industryId?: string; country?: string | null; lengthMin?: number; mode?: string;
  categories?: { id: string; label: string; score: number }[]; deliverables?: number;
}

export function OriginalSimulation({ view, dash, isAdmin, onScreen }: { view: LabPreview; dash: Dashboard | null; isAdmin: boolean; onScreen?: (screen: string) => void }) {
  const ws = useWorkplace();
  const frame = useRef<HTMLIFrameElement>(null);
  const theme = (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') as 'light' | 'dark';
  const session = loadSession();
  const userKey = session?.email ? hashKey(session.email.toLowerCase()) : 'offline';
  const bridge = useMemo(() => buildSimBridge({ view, dash, isAdmin, userKey, theme }),
    // theme changes are followed live inside the frame; access changes reload it
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view.mode, view.plan, view.level, view.programmes.join(','), dash, isAdmin, userKey]);
  const key = JSON.stringify(bridge.levels) + bridge.admin + bridge.user;

  // Set before the frame loads: the simulation reads it from its parent (same origin) and keeps a session copy.
  window.__JOVLIS_SIM_BRIDGE__ = bridge;
  try { sessionStorage.setItem('jovlis.sim.bridge', JSON.stringify(bridge)); } catch { /* storage may be blocked */ }

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      const m = e.data as { source?: string; type?: string; data?: unknown };
      if (!m || m.source !== 'jovlis-sim') return;
      if (m.type === 'screen') onScreen?.(String((m.data as { screen?: string })?.screen ?? ''));
      if (m.type === 'shift:report') {
        const r = m.data as ShiftReport;
        void ws.log([{
          app: 'workplace', type: 'simulation.shift_report',
          summary: `Shift report: ${r.title} at ${r.company} (${r.length}), ${r.overall}/100 ${r.letter}`.slice(0, 300),
          payload: { ...r, evidence: 'practice', source: 'original-simulation' },
        }]);
      }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [ws, onScreen]);

  const none = !bridge.admin && Object.keys(bridge.levels).length === 0;
  if (none) {
    return (
      <div className="mx-auto max-w-2xl p-8 text-[14px]">
        <h2 className="font-display text-[22px] font-semibold">Simulation Lab</h2>
        <p className="mt-2 text-text-2">Your subscription does not include a programme with Simulation Lab workplaces yet. When it does, you will choose your workplace, industry, client country, assignment and shift here, read the briefing and clock in.</p>
      </div>
    );
  }
  return (
    <iframe
      key={key}
      ref={frame}
      src="./sim/index.html"
      title="Simulation Lab workplace"
      className="block h-full w-full border-0 bg-bg"
      allow="microphone; clipboard-write"
    />
  );
}
