import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { PreferencesProvider } from '../design-system/theme';
import { LabProvider } from '../lab/LabContext';
import { MockLabApi, FIXTURE } from '../lab/mockApi';
import { CrmPractice } from '../prototype/pages/CrmPractice';
import { Dashboard } from '../prototype/pages/Dashboard';
import type { PreferenceStore } from '../design-system/preferences';
import { DEFAULT_PREFERENCES } from '../design-system/preferences';

const memStore: PreferenceStore = { load: () => ({ ...DEFAULT_PREFERENCES }), save: () => undefined };
const wrap = (api: MockLabApi, ui: React.ReactNode) => render(<PreferencesProvider store={memStore}><LabProvider api={api}>{ui}</LabProvider></PreferencesProvider>);

describe('CRM practice screen', () => {
  it('shows the server lock reason before the lesson is complete', async () => {
    wrap(new MockLabApi(), <CrmPractice exercise="crm.contact_types.v1" go={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start practice' }));
    expect(await screen.findByText('Complete a lesson first')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open lesson' })).toBeTruthy();
  });

  it('runs create → edit stage → submit and shows feedback', async () => {
    const api = new MockLabApi();
    for (const l of FIXTURE.slice(0, 4)) await api.completeLesson(l.id);
    wrap(api, <CrmPractice exercise="crm.contact_types.v1" go={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start practice' }));
    await screen.findByText('No contacts yet');
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Okafor' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@harbourline.example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
    const row = await screen.findByRole('row', { name: /Ada Okafor/ });
    fireEvent.click(within(row).getByRole('button', { name: 'Edit Ada Okafor' }));
    fireEvent.change(screen.getByLabelText('Lifecycle stage'), { target: { value: 'prospect' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(within(screen.getByRole('row', { name: /Ada Okafor/ })).getByText('Prospect')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Submit for feedback' }));
    expect(await screen.findByText('All checks passed')).toBeTruthy();
    expect(screen.getByText('Provisional')).toBeTruthy();
  });

  it('shows the validation message for a real-looking email', async () => {
    const api = new MockLabApi();
    for (const l of FIXTURE.slice(0, 4)) await api.completeLesson(l.id);
    wrap(api, <CrmPractice exercise="crm.contact_types.v1" go={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start practice' }));
    await screen.findByText('No contacts yet');
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Okafor' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
    expect((await screen.findByRole("alert")).textContent).toContain(".example");
  });
});

describe('Dashboard', () => {
  it('shows only real values from the API (zeros for a new student)', async () => {
    wrap(new MockLabApi(), <Dashboard go={() => undefined} />);
    expect(await screen.findByText('No certificates or badges issued yet.')).toBeTruthy();
    expect(screen.queryByText(/Amara/)).toBeNull();
    expect(screen.queryByText(/[1-9]\d* lessons? completed/i)).toBeNull();
  });
});
