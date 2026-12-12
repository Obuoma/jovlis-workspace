import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PreferencesProvider } from '../design-system/theme';
import { LabProvider } from '../lab/LabContext';
import { MockLabApi } from '../lab/mockApi';
import { SimLabApp, access, type LabPreview } from '../simlab/SimLabApp';
import { WORKSPACES } from '../simlab/workspaces';
import type { PreferenceStore } from '../design-system/preferences';
import { DEFAULT_PREFERENCES } from '../design-system/preferences';

const memStore: PreferenceStore = { load: () => ({ ...DEFAULT_PREFERENCES }), save: () => undefined };
const wrap = (api: MockLabApi) => render(<PreferencesProvider store={memStore}><LabProvider api={api}><SimLabApp /></LabProvider></PreferencesProvider>);
const admin = () => new MockLabApi({ signedIn: true, active: true, plan: 'starter', programmes: ['CR'], role: 'admin', name: 'Admin' });
const student = () => new MockLabApi({ signedIn: true, active: true, plan: 'starter', programmes: ['CR'], role: 'student', name: 'Student' });

beforeEach(() => { localStorage.clear(); window.location.hash = '/'; });

describe('administrator preview (API rules)', () => {
  it('cannot be switched on by a student', () => {
    const api = student();
    const r = api.setAdminPreview(true);
    expect(r.ok).toBe(false);
    expect(api.authorize('crm.contacts').allowed).toBe(false);
  });

  it('unlocks every feature for an administrator without completing lessons', () => {
    const api = admin();
    expect(api.authorize('crm.contacts').allowed).toBe(false);
    expect(api.setAdminPreview(true).ok).toBe(true);
    const d = api.authorize('crm.contacts');
    expect(d.allowed && d.unlocked_by).toBe('admin_preview');
    expect(api.completed.size).toBe(0); // nothing was auto-completed
    expect(api.audit.some((a) => a.action === 'admin_preview')).toBe(true);
  });

  it('opens all five programmes at all five levels in the curriculum', async () => {
    const api = admin(); api.setAdminPreview(true);
    const c = await api.curriculum('AI');
    expect(c.ok && c.max_level).toBe(5);
    expect(c.ok && c.levels[4].modules[0].lessons[0].state).toBe('available');
  });

  it('package preview applies the plan rules and switching off restores them', async () => {
    const api = admin();
    api.setPreviewPackage('professional', ['VA']);
    let c = await api.curriculum('VA');
    expect(c.ok && c.max_level).toBe(2);
    c = await api.curriculum('CR');
    expect(c.ok && c.enrolled).toBe(false);
    api.setPreviewPackage(null);
    c = await api.curriculum('CR');
    expect(c.ok && c.max_level).toBe(1);
  });
});

describe('package access rules', () => {
  const base: LabPreview = { mode: 'student', plan: 'starter', programmes: ['CR'], programme: 'CR', level: 1 };
  it('Starter is one programme at Level 1', () => {
    expect(access(base, 'CR').maxLevel).toBe(1);
    expect(access(base, 'AI').maxLevel).toBe(0);
  });
  it('Expert is three programmes at Level 4; Mastery is all five at Level 5', () => {
    const e = { ...base, plan: 'expert' as const, programmes: ['CR', 'AI', 'DM'] as LabPreview['programmes'] };
    expect(access(e, 'DM').maxLevel).toBe(4);
    expect(access(e, 'VA').maxLevel).toBe(0);
    expect(access({ ...base, plan: 'mastery' }, 'VA').maxLevel).toBe(5);
  });
  it('administrator preview reaches everything', () => {
    expect(access({ ...base, mode: 'admin' }, 'SA').maxLevel).toBe(5);
  });
});

describe('Simulation Lab app', () => {
  it('shows the preview bar to an administrator, and a Return to Student Portal link', async () => {
    wrap(admin());
    expect(await screen.findByRole('region', { name: 'Administrator preview controls' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Return to Student Portal/ })).toBeTruthy();
  });

  it('never shows the preview bar to a student', async () => {
    wrap(student());
    await screen.findByText('Applications');
    expect(screen.queryByRole('region', { name: 'Administrator preview controls' })).toBeNull();
  });

  it('a student sees their own package even if preview settings were left in the browser', async () => {
    localStorage.setItem('jovlis.labPreview', JSON.stringify({ mode: 'admin', plan: 'mastery', programmes: ['AI'], programme: 'AI', level: 5 }));
    const api = student();
    wrap(api);
    expect(await screen.findByText(/not included in your plan/)).toBeTruthy();
    expect(await screen.findByText('Starter')).toBeTruthy();
    expect(screen.queryByText('All packages')).toBeNull();
    expect(api.previewing).toBe(false);
  });

  it('switches programme workspaces', async () => {
    wrap(admin());
    fireEvent.change(await screen.findByLabelText('Programme'), { target: { value: 'AI' } });
    expect(await screen.findByRole('heading', { name: 'Automation Engineering Studio' })).toBeTruthy();
    expect(screen.queryByText('JOVLIS Mail')).toBeNull(); // VA tools are not shown in the AI workspace
  });

  it('opens the CRM directly in administrator preview without lessons', async () => {
    const api = admin();
    wrap(api);
    await screen.findByText('Applications');
    fireEvent.click(screen.getAllByRole('button', { name: 'Open' })[0]);
    // the full CRM opens on the shared workplace store with the synthetic company's contacts
    expect(await screen.findByRole('heading', { name: 'Contacts' })).toBeTruthy();
    expect(await screen.findByText('Daniel Reyes')).toBeTruthy();
  });

  it('still launches the guided CRM exercise from Guided Practice', async () => {
    window.location.hash = '/mode/guided';
    wrap(admin());
    fireEvent.click(await screen.findByRole('button', { name: /Launch in Guided Practice/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Start practice' }));
    expect(await screen.findByText('No contacts yet')).toBeTruthy();
  });

  it('in Student Experience on a package without CRM, the CRM cannot be opened', async () => {
    localStorage.setItem('jovlis.labPreview', JSON.stringify({ mode: 'student', plan: 'starter', programmes: ['VA'], programme: 'CR', level: 1 }));
    const api = admin();
    wrap(api);
    expect(await screen.findByText(/not in the package you are previewing/)).toBeTruthy();
    await waitFor(() => expect(api.authorize('crm.contacts').allowed).toBe(false));
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
  });
});

describe('workspace registry', () => {
  it('lists five workspaces and marks only built apps as openable', () => {
    expect(Object.keys(WORKSPACES)).toHaveLength(5);
    const openable = Object.values(WORKSPACES).flatMap((w) => w.apps.filter((a) => a.open));
    expect(openable.map((a) => a.key)).toEqual(['va.mail', 'va.calendar', 'va.documents', 'va.drive', 'va.projects', 'va.vault', 'sa.crm', 'cr.crm', 'cr.calendars']);
    expect(openable.every((a) => a.open!.startsWith('/app/'))).toBe(true);
    // nothing is marked production ready or approved
    expect(openable.some((a) => a.stages.includes('production') || a.stages.includes('approval'))).toBe(false);
    expect(Object.values(WORKSPACES).flatMap((w) => w.apps)).toHaveLength(58);
  });
});
