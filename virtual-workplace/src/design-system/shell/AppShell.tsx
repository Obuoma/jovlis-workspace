import { useEffect, useState, type ReactNode } from 'react';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { ContextPanel } from './ContextPanel';
import { CommandPalette, type PaletteAction } from './CommandPalette';
import { usePreferences } from '../theme';
import type { ProgrammeCode } from '../../prototype/registry';

/** Sidebar + top bar + main + optional right panel. The shell stays mounted between pages. */
export function AppShell({ route, go, title, panel, actions, children, footer }: {
  route: string; go: (to: string) => void; title: string; panel?: ReactNode; actions?: PaletteAction[]; children: ReactNode; footer?: ReactNode;
}) {
  const { prefs, setPref } = usePreferences();
  const [palette, setPalette] = useState(false);
  const [programme, setProgramme] = useState<ProgrammeCode>('CR');
  const narrow = useNarrow();
  // On phones the sidebar shows icons only and the side panel opens only when asked, so content gets the width.
  const [panelOnNarrow, setPanelOnNarrow] = useState(false);
  const collapsed = narrow || prefs.sidebarCollapsed;
  const panelOpen = narrow ? panelOnNarrow : prefs.contextPanelOpen;
  const togglePanel = () => (narrow ? setPanelOnNarrow((v) => !v) : setPref('contextPanelOpen', !prefs.contextPanelOpen));
  const closePanel = () => (narrow ? setPanelOnNarrow(false) : setPref('contextPanelOpen', false));
  return (
    <div className="flex h-full overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <Sidebar route={route} go={go} collapsed={collapsed} onToggle={() => setPref('sidebarCollapsed', !prefs.sidebarCollapsed)} footer={footer}
        closed={prefs.navClosed} onToggleGroup={(g) => setPref('navClosed', prefs.navClosed.includes(g) ? prefs.navClosed.filter((x) => x !== g) : [...prefs.navClosed, g])} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={title} programme={programme} onProgramme={setProgramme} onSearch={() => setPalette(true)} onTogglePanel={togglePanel} notifications={0} />
        <div className="flex min-h-0 flex-1">
          <main id="main" tabIndex={-1} className="scroll-thin min-w-0 flex-1 overflow-y-auto px-4 py-6 md:px-10 md:py-9">{children}</main>
          {panelOpen && <ContextPanel onClose={closePanel}>{panel}</ContextPanel>}
        </div>
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} go={go} extra={actions} />
    </div>
  );
}

function useNarrow(query = '(max-width: 767px)') {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [narrow, setNarrow] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const m = window.matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, [query]);
  return narrow;
}
