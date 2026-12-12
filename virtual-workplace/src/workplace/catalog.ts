/** Application catalogue for the launcher: the ten shared workplace applications plus each programme's own. */
import type { LucideIcon } from 'lucide-react';
import { WORKSPACES, type LabApp } from '../simlab/workspaces';
import type { ProgrammeCode } from '../prototype/registry';

export interface CatalogApp {
  id: string; name: string; summary: string; icon: LucideIcon; category: string; programme: ProgrammeCode | 'shared';
  level: number; route?: string; implemented: boolean; note?: string; colour: string;
}

const SHARED: { name: string; from: [ProgrammeCode, string]; category: string; colour: string }[] = [
  { name: 'JOVLIS Mail', from: ['VA', 'va.mail'], category: 'Communication', colour: '#2563EB' },
  { name: 'JOVLIS Team Chat', from: ['VA', 'va.chat'], category: 'Communication', colour: '#7C3AED' },
  { name: 'JOVLIS Calendar', from: ['VA', 'va.calendar'], category: 'Productivity', colour: '#0EA5E9' },
  { name: 'JOVLIS Documents', from: ['VA', 'va.documents'], category: 'Productivity', colour: '#0054C7' },
  { name: 'JOVLIS Sheets', from: ['VA', 'va.sheets'], category: 'Productivity', colour: '#16A34A' },
  { name: 'JOVLIS Drive', from: ['VA', 'va.drive'], category: 'Productivity', colour: '#F59E0B' },
  { name: 'JOVLIS Projects', from: ['VA', 'va.projects'], category: 'Productivity', colour: '#DB2777' },
  { name: 'JOVLIS CRM', from: ['CR', 'cr.crm'], category: 'Customers', colour: '#0D9488' },
  { name: 'JOVLIS Forms', from: ['CR', 'cr.forms'], category: 'Customers', colour: '#9333EA' },
  { name: 'JOVLIS Helpdesk', from: ['VA', 'va.helpdesk'], category: 'Customers', colour: '#EA580C' },
  { name: 'JOVLIS Credential Vault', from: ['VA', 'va.vault'], category: 'Security', colour: '#081426' },
];
const SHARED_NAMES = new Set(SHARED.map((s) => s.name));
const find = (code: ProgrammeCode, key: string) => WORKSPACES[code].apps.find((a) => a.key === key)!;
const toCat = (a: LabApp, programme: CatalogApp['programme'], category: string, colour: string): CatalogApp => ({
  id: a.key, name: a.name, summary: a.summary, icon: a.icon, category, programme, level: a.level, route: a.open?.startsWith('/app/') ? a.open : undefined,
  implemented: !!a.open?.startsWith('/app/'), note: a.note, colour,
});

export const SHARED_APPS: CatalogApp[] = SHARED.map((s) => ({ ...toCat(find(...s.from), 'shared', s.category, s.colour), level: 1 }));

/** Shared apps first, then the programme's own (by name, so a programme copy of a shared app is not listed twice). */
export function catalogFor(code: ProgrammeCode): CatalogApp[] {
  const ws = WORKSPACES[code];
  const own = ws.apps.filter((a) => !SHARED_NAMES.has(a.name) && !(a.open === '/app/crm' || a.open === '/app/calendar')).map((a) => toCat(a, code, 'Programme applications', ws.accent));
  return [...SHARED_APPS, ...own];
}
/** Every registered application (the 57 in the implementation matrix), for the administrator development view. */
export function allApps(): CatalogApp[] {
  return (Object.keys(WORKSPACES) as ProgrammeCode[]).flatMap((c) => WORKSPACES[c].apps.map((a) => toCat(a, c, c, WORKSPACES[c].accent)));
}
export const appRouteKey = (route: string) => route.replace(/^\/app\//, '').split('~')[0];
