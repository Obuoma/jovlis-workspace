/**
 * Exercise templates for the Watch and Build demonstration (lesson crm-operations-m2-l4). Kept free of
 * application code so the server-side grader can load them too.
 */
import { registerTemplates, type ScenarioTemplate, type ScenarioStep } from '../sim/scenarios';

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


