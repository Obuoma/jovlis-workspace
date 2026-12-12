/**
 * Student interface preferences (theme, sidebar, panels, low-bandwidth).
 *
 * The prototype stores them in localStorage. In the portal the same interface is
 * backed by a `lab.user_preferences` row (one per student, RLS: owner only) so the
 * choice follows the student across devices; localStorage stays as the first-paint cache.
 */
export type ThemePreference = 'light' | 'dark' | 'system';

export interface Preferences {
  theme: ThemePreference;
  sidebarCollapsed: boolean;
  contextPanelOpen: boolean;
  contextPanelWidth: number;
  lowBandwidth: boolean;
  mode: 'learning' | 'working';
  /** Navigation groups the student folded away. */
  navClosed: string[];
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  sidebarCollapsed: false,
  contextPanelOpen: false,
  contextPanelWidth: 320,
  lowBandwidth: false,
  mode: 'learning',
  navClosed: [],
};

export interface PreferenceStore {
  load(): Preferences;
  save(p: Preferences): void;
}

const KEY = 'jovlis.prefs';
const THEME_KEY = 'jovlis.theme'; // read by the inline first-paint script in index.html

export const CONTEXT_PANEL_MIN = 300;
export const CONTEXT_PANEL_MAX = 340;

export function clampPanelWidth(w: number): number {
  return Math.min(CONTEXT_PANEL_MAX, Math.max(CONTEXT_PANEL_MIN, Math.round(w)));
}

export function sanitise(raw: unknown): Preferences {
  const p = { ...DEFAULT_PREFERENCES };
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Record<string, unknown>;
  if (r.theme === 'light' || r.theme === 'dark' || r.theme === 'system') p.theme = r.theme;
  if (typeof r.sidebarCollapsed === 'boolean') p.sidebarCollapsed = r.sidebarCollapsed;
  if (typeof r.contextPanelOpen === 'boolean') p.contextPanelOpen = r.contextPanelOpen;
  if (typeof r.contextPanelWidth === 'number' && Number.isFinite(r.contextPanelWidth)) p.contextPanelWidth = clampPanelWidth(r.contextPanelWidth);
  if (typeof r.lowBandwidth === 'boolean') p.lowBandwidth = r.lowBandwidth;
  if (r.mode === 'learning' || r.mode === 'working') p.mode = r.mode;
  if (Array.isArray(r.navClosed)) p.navClosed = r.navClosed.filter((x): x is string => typeof x === 'string').slice(0, 8);
  return p;
}

export const localPreferenceStore: PreferenceStore = {
  load() {
    try {
      return sanitise(JSON.parse(localStorage.getItem(KEY) || 'null'));
    } catch {
      return { ...DEFAULT_PREFERENCES };
    }
  },
  save(p) {
    try {
      localStorage.setItem(KEY, JSON.stringify(p));
      localStorage.setItem(THEME_KEY, p.theme);
    } catch {
      /* storage full or blocked: preferences stay in memory for this session */
    }
  },
};
