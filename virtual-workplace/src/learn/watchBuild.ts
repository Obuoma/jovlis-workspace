/**
 * Watch and Build demonstration: import and clean a contact list in the CRM (lesson crm-operations-m2-l4).
 *
 *   Watch       the simulated instructor performs each step inside the real CRM screens of a demo
 *               workspace: the control is highlighted, the reason is explained, then it is clicked.
 *   Build Along the student repeats the task in their own task workspace. After every change the step is
 *               re-checked against the saved records (the same checks the scenario engine grades with), and
 *               a regression or a typical mistake gets specific help.
 *   Your Turn   a similar task with a different, larger file and different people. No steps are shown; the
 *               result is judged on the records the student produced, not on what was clicked.
 */
import { registerTemplates, type ScenarioTemplate, type ScenarioStep } from '../sim/scenarios';
import type { SimEngine } from '../sim/engine';
import type { Contact, DriveFile } from '../workplace/model';
import { importCsv, mergeAll, suppressFromCsv, suppressOptOuts } from '../sim/ops';

const manager = { name: 'Folake Adebayo', role: 'Head of Sales, Lumenstack (your manager)', email: 'folake.adebayo@lumenstack.example' };

const STEPS: ScenarioStep[] = [
  { key: 'brief', label: 'Read the request', app: 'mail', category: 'process', check: { type: 'brief_read' }, hint: 'Mail: the email from Folake is at the top.' },
  { key: 'import', label: 'Import the file into the empty CRM', app: 'crm', category: 'technical', check: { type: 'imported', params: { min: 50 } }, hint: 'CRM > Contacts > Import > choose the file from Drive.' },
  { key: 'fields', label: 'Keep Industry, Employees and Country as custom fields', app: 'crm', category: 'technical', check: { type: 'custom_fields' }, hint: 'Leave "Import other columns as custom fields" ticked.' },
  { key: 'dedupe', label: 'Merge duplicate contacts', app: 'crm', category: 'technical', check: { type: 'duplicates_resolved' }, hint: 'CRM > Data quality > Merge all, or review each group in Duplicates.' },
  { key: 'verify', label: 'Verify every email address', app: 'crm', category: 'technical', check: { type: 'verified' }, hint: 'CRM > Data quality > Verify emails.' },
  { key: 'invalid', label: 'Tag invalid addresses so nobody emails them', app: 'crm', category: 'judgement', check: { type: 'invalid_handled' }, hint: 'CRM > Data quality > Tag invalid emails.' },
  { key: 'phones', label: 'Standardise phone numbers', app: 'crm', category: 'technical', check: { type: 'phones_normalised' }, hint: 'CRM > Data quality > Standardise phones.' },
  { key: 'names', label: 'Fix name formatting', app: 'crm', category: 'technical', check: { type: 'names_formatted' }, hint: 'CRM > Data quality > Fix name formatting.' },
  { key: 'stages', label: 'Correct lifecycle stages', app: 'crm', category: 'judgement', check: { type: 'stages_fixed' }, hint: 'Nobody on a lead list is a customer: change them to Lead.' },
  { key: 'dnc', label: 'Suppress everyone who opted out', app: 'crm', category: 'compliance', check: { type: 'dnc_suppressed' }, hint: 'CRM > Deliverability: import the old suppression list and add contacts whose Consent says they opted out.' },
];

const base = {
  programme: 'CR', level: 1, module: 'CRM data management', lesson: 'crm-operations-m2-l4', difficulty: 'foundation' as const,
  workspace: 'task' as const, dependsOn: null, apps: ['mail', 'crm', 'drive'],
  introduces: ['A lead file in Drive with seeded data problems', 'An old suppression list'],
  objectives: ['Import without losing data', 'Leave the list clean and safe to use'],
  stakeholders: [manager],
  dataProblems: ['Exact and fuzzy duplicates', 'Broken and dead email addresses', 'Mixed phone formats', 'Badly capitalised names', 'Leads wrongly marked Customer', 'People who opted out earlier'],
  alternatives: ['Merging duplicate groups one by one in Duplicates instead of Merge all', 'Adding opted-out contacts manually instead of in bulk'],
  mistakes: [{ label: 'Importing without custom fields', consequence: 'Targeting data is lost and must be rebuilt.' }, { label: 'Skipping suppression', consequence: 'People who opted out are emailed: complaints and a compliance breach.' }],
  completion: ['Every check passes'], followUps: ['sa.outbound_campaign'], randomisation: ['People, companies and which rows carry which problem'],
  passMark: 80, coaching: [], events: [],
};

export const WB_ALONG: ScenarioTemplate = {
  ...base, key: 'cr.wb_import_clean', title: 'Watch and Build: import and clean a contact list',
  brief: { subject: 'Trade fair leads: please import and tidy', body: 'Hi,\n\nThe trade fair list is in Drive (Campaign files > Trade fair leads.csv). Please import it into the CRM and clean it so marketing can use it safely: no duplicates, no invalid addresses, consistent phones and names, correct stages, and nobody who opted out.\n\nThanks,\nFolake' },
  // the sending domain is already set up: this exercise is about the data, but the suppression list lives in Deliverability
  starting: { dataset: 60, fileName: 'Trade fair leads.csv', domain: { name: 'mail.lumenstack.example', ageDays: 60, auth: 'full', reputation: 80 }, mailboxLimit: 50, emptyCrm: true },
  steps: STEPS,
};

export const WB_TURN: ScenarioTemplate = {
  ...base, key: 'cr.wb_import_clean_turn', title: 'Your Turn: import and clean the partner referral list',
  brief: { subject: 'Partner referrals: ready for the newsletter?', body: 'Hi,\n\nOur partners sent their referrals (Drive: Campaign files > Partner referrals.csv). Before the newsletter goes out I need this list in the CRM and safe to email. You know the standard.\n\nFolake' },
  starting: { dataset: 80, fileName: 'Partner referrals.csv', domain: { name: 'mail.lumenstack.example', ageDays: 60, auth: 'full', reputation: 80 }, mailboxLimit: 50, emptyCrm: true },
  steps: STEPS.map((s) => (s.key === 'import' ? { ...s, check: { type: 'imported', params: { min: 68 } } } : s)),
};
export const WATCH_BUILD_TEMPLATES = [WB_ALONG, WB_TURN];
registerTemplates(WATCH_BUILD_TEMPLATES);

// ------------------------------------------------------------------ Watch: the instructor's script
export interface UiAction { rail?: string; click?: string; startsWith?: boolean; last?: boolean; optional?: boolean }
export interface WatchStep { key: string; say: string; why: string; ui: UiAction[]; fallback: (e: SimEngine, file: string) => Promise<unknown> }

const csv = (e: SimEngine, name: string) => e.ws.list<DriveFile>('file').find((f) => f.data.name === name)?.data.content ?? '';

export const WATCH: WatchStep[] = [
  { key: 'brief', say: 'I start by reading the request in full. It tells me where the file is and what "clean" means for this team.', why: 'Every data task starts from the request: it defines the source, the standard and who will use the result.', ui: [], fallback: async (e) => { const b = e.ws.list<{ sim?: { brief?: string }; read: boolean }>('email').find((x) => x.data.sim?.brief); if (b) await e.ws.save([e.ws.patch(b, { read: true })]); } },
  { key: 'import', say: 'In the CRM I open Contacts and choose Import, then pick the file from Drive. I keep "Import other columns as custom fields" ticked.', why: 'Mapping every column now means Industry, Employees and Country arrive as fields we can segment on later.', ui: [{ rail: 'Contacts' }, { click: 'Import' }, { click: '@file' }, { click: 'Import ', startsWith: true, last: true }, { click: 'Done', optional: true }], fallback: async (e, f) => { await importCsv(e.ws, csv(e, f), { owner: 'Instructor' }); await e.processDue(); } },
  { key: 'dedupe', say: 'Data quality shows duplicate groups: the same buyer with a personal and a work address. Merge all keeps the suggested record, the one with the work email and the most data.', why: 'Duplicates split history and make people receive the same email twice.', ui: [{ rail: 'Data quality' }, { click: 'Merge all (suggested record kept)' }], fallback: (e) => mergeAll(e.ws) },
  { key: 'verify', say: 'Next I verify every address. The check marks each one valid, invalid, role or catch-all.', why: 'Sending to dead addresses causes hard bounces, which damage the sending domain\'s reputation.', ui: [{ rail: 'Data quality' }, { click: 'Verify emails' }], fallback: (e) => e.verifyContacts() },
  { key: 'invalid', say: 'Then I tag the invalid ones, so no segment or workflow can email them.', why: 'Verifying is not enough: the result must change what the system does.', ui: [{ click: 'Tag invalid emails' }], fallback: (e) => e.bulkContacts('tag_invalid') },
  { key: 'phones', say: 'I standardise phones to international format.', why: 'Diallers, WhatsApp and SMS tools need the country code.', ui: [{ click: 'Standardise phones' }], fallback: (e) => e.bulkContacts('phones') },
  { key: 'names', say: 'I fix capitalisation so greetings read naturally.', why: '"Hi ADAEZE" in an email looks automated and careless.', ui: [{ click: 'Fix name formatting' }], fallback: (e) => e.bulkContacts('names') },
  { key: 'stages', say: 'Some rows say Customer. Nobody on a trade fair list is a customer yet, so I change them to Lead.', why: 'Wrong stages break reports and can send customer-only messages to strangers.', ui: [{ click: 'Change imported Customers to Lead' }], fallback: (e) => e.bulkContacts('stage_lead') },
  { key: 'dnc', say: 'Finally, in Deliverability I import the old suppression list and add the contacts whose Consent column says they opted out.', why: 'An opt-out must be honoured everywhere, whatever list the person later appears on.', ui: [{ rail: 'Deliverability' }, { click: 'Import Old suppression list.csv' }, { click: 'Add ', startsWith: true, optional: true }], fallback: async (e) => { await suppressFromCsv(e, csv(e, 'Old suppression list.csv'), 'Old suppression list'); await suppressOptOuts(e); } },
];

// ------------------------------------------------------------------ Build Along: contextual help on mistakes
export interface StepState { key: string; label: string; passed: boolean; na?: boolean; detail: string; hint: string }

/** Specific help when the saved records show a typical mistake, or when a step that was done is undone. */
export function mistakeHelp(e: SimEngine, steps: StepState[], before: Record<string, boolean>): string[] {
  const out: string[] = [];
  const contacts = e.ws.list<Contact>('contact');
  const by = Object.fromEntries(steps.map((s) => [s.key, s]));
  for (const s of steps) if (before[s.key] && !s.passed) out.push(`Your last change undid "${s.label}": ${s.detail}`);
  if (by.import?.passed && !by.fields?.passed && contacts.length) out.push('The contacts were imported without their extra columns. Delete them (select all, Delete) and import again with "Import other columns as custom fields" ticked.');
  const csvCount = contacts.filter((c) => c.data.source === 'CSV import').length;
  if (csvCount > 0 && by.dedupe && !by.dedupe.passed && by.verify?.passed) out.push('You verified before merging duplicates. That works, but merge first next time: it is fewer addresses to check.');
  if (contacts.some((c) => c.data.stage === 'customer' && c.data.source === 'CSV import') && by.stages && !by.stages.passed && by.names?.passed) out.push('Some imported leads are still marked Customer. Filter Contacts by stage Customer.');
  return out;
}

/** Your Turn feedback: outcomes only, judged on the records. */
export function yourTurnOutcome(steps: StepState[]) {
  const scored = steps.filter((s) => s.key !== 'brief' && !s.na);
  const met = scored.filter((s) => s.passed);
  return { met: met.length, total: scored.length, score: Math.round((met.length / Math.max(1, scored.length)) * 100), missing: scored.filter((s) => !s.passed).map((s) => `${s.label}: ${s.detail}`) };
}
