/** Mounts one workplace application, after the server (or offline store) says the student may use it. */
import { Lock, Loader2 } from 'lucide-react';
import { Button } from '../design-system/components/ui';
import { useEffect } from 'react';
import { useWorkplace } from './context';
import { usePrefs } from './Launcher';
import type { AppKey } from './store';
import { MailApp } from './apps/Mail';
import { CalendarApp } from './apps/Calendar';
import { DocumentsApp } from './apps/Documents';
import { DriveApp } from './apps/Drive';
import { ProjectsApp } from './apps/Projects';
import { CrmApp } from './apps/Crm';
import { VaultApp } from './apps/Vault';

export const APP_TITLES: Record<string, string> = { mail: 'Mail', calendar: 'Calendar', documents: 'Documents', drive: 'Drive', projects: 'Projects', crm: 'CRM', vault: 'Credential Vault' };
const APPS: Record<string, () => JSX.Element> = { mail: MailApp, calendar: CalendarApp, documents: DocumentsApp, drive: DriveApp, projects: ProjectsApp, crm: CrmApp, vault: VaultApp };
const REASONS: Record<string, string> = {
  not_signed_in: 'Sign in to open your workplace.',
  subscription_inactive: 'Your subscription is not active, so workplace applications are closed. Your saved work is kept.',
  not_enrolled: 'This application is not part of the programmes in your plan.',
  not_available: 'This application is not available yet.',
};

export function WorkplaceAppHost({ appKey }: { appKey: string }) {
  const ws = useWorkplace();
  const App = APPS[appKey];
  const { prefs, update } = usePrefs();
  const ready = ws.status === 'ready' && !!App && ws.allowed(appKey as AppKey);
  // keep "Recently opened" in the launcher true however the app was reached (links, shortcuts, tabs)
  useEffect(() => {
    if (ready && prefs.recent[0] !== appKey) void update({ recent: [appKey, ...prefs.recent.filter((k) => k !== appKey)].slice(0, 8) });
  }, [ready, appKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (ws.status === 'loading') return <div className="grid h-full place-items-center text-text-2" aria-busy="true"><span className="inline-flex items-center gap-2 text-[13px]"><Loader2 size={16} className="animate-spin" aria-hidden />Opening your workspace…</span></div>;
  if (ws.status === 'error') return <div role="alert" className="grid h-full place-items-center p-6"><div className="max-w-md text-center"><p className="font-semibold">Your workspace could not be loaded</p><p className="mt-1 text-[13px] text-text-2">{ws.error?.message}</p><Button className="mt-3" onClick={() => void ws.load()}>Try again</Button></div></div>;
  if (!App || !ws.allowed(appKey as AppKey)) {
    const reason = ws.apps[appKey]?.reason ?? 'not_available';
    return <div className="grid h-full place-items-center p-6"><div className="max-w-md text-center"><span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-surface-2"><Lock size={20} aria-hidden /></span><p className="font-semibold">Not available</p><p className="mt-1 text-[13px] text-text-2">{REASONS[reason] ?? REASONS.not_available}</p></div></div>;
  }
  return <App />;
}
