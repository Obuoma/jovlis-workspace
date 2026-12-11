import { useState, type ReactNode } from 'react';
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
  return (
    <div className="flex h-full overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <Sidebar route={route} go={go} collapsed={prefs.sidebarCollapsed} onToggle={() => setPref('sidebarCollapsed', !prefs.sidebarCollapsed)} footer={footer} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={title} programme={programme} onProgramme={setProgramme} onSearch={() => setPalette(true)} onTogglePanel={() => setPref('contextPanelOpen', !prefs.contextPanelOpen)} notifications={0} />
        <div className="flex min-h-0 flex-1">
          <main id="main" tabIndex={-1} className="scroll-thin min-w-0 flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
          {prefs.contextPanelOpen && <ContextPanel onClose={() => setPref('contextPanelOpen', false)}>{panel}</ContextPanel>}
        </div>
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} go={go} extra={actions} />
    </div>
  );
}
