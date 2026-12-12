import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { WorkplaceProvider, useSim } from '../workplace/context';
import { LocalBackend } from '../workplace/local';
import { CrmApp } from '../workplace/apps/Crm';
import { ScenarioCentre, SimBar } from '../sim/ui/Scenarios';
import type { SimEngine } from '../sim/engine';
import { buildCampaign, prepareData, answerAll } from './simScenario';

function memStorage() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; }
let engine: SimEngine | null = null;
function Probe() { engine = useSim(); return null; }

describe('simulation screens', () => {
  it('render every CRM outreach section, the clock and the scenario centre with a running scenario', async () => {
    render(<WorkplaceProvider backend={new LocalBackend('ui-sim', memStorage())}><Probe /><SimBar /><ScenarioCentre isAdmin /><CrmApp /></WorkplaceProvider>);
    await waitFor(() => expect(engine?.ws.status).toBe('ready'));
    expect(screen.getByRole('heading', { name: 'Scenario library' })).toBeTruthy();
    await act(async () => { await engine!.start('sa.outbound_campaign', { mode: 'guided', seed: 'ui' }); });
    await act(async () => { await prepareData(engine!); const ids = await buildCampaign(engine!); await engine!.launch(ids.campId); await engine!.advance(engine!.businessDaysMs(3), '+3'); await answerAll(engine!); });
    expect(screen.getByText(/Simulated time/)).toBeTruthy();
    expect(screen.getByText(/steps complete/)).toBeTruthy();
    for (const [rail, heading] of [['Data quality', 'Data quality'], ['Segments', 'Segments'], ['Template studio', 'Template studio'], ['Workflows', 'Workflows'], ['Campaigns', 'Campaigns'], ['Conversations', 'Conversations'], ['Deliverability', 'Deliverability']]) {
      fireEvent.click(screen.getAllByRole('button', { name: new RegExp(`^${rail}`) }).at(-1)!);
      await waitFor(() => expect(screen.getAllByRole('heading', { name: new RegExp(heading) }).length).toBeGreaterThan(0));
    }
    fireEvent.click(screen.getAllByRole('button', { name: /^Campaigns/ }).at(-1)!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Open' }).at(-1)!);
    await waitFor(() => expect(screen.getByText(/Inbox placement/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'diagnostics' }));
    await waitFor(() => expect(screen.getByText(/What affected delivery/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'assessment' }));
    await waitFor(() => expect(screen.getByText(/out of 100/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'snapshots' }));
    await waitFor(() => expect(screen.getByText(/Start of/)).toBeTruthy());
  }, 30000);
});
