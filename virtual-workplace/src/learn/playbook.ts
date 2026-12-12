/**
 * Playbook: a professional knowledge library shown beside the student's work, filtered by the open
 * application and the current scenario step. Articles marked `revealsAnswers` give away how a graded step
 * is done, so they are hidden while an Assessment-mode run is open (BUG-17 / Joy's brief section 6).
 *
 * Several articles are adapted from the previous JOVLIS Workspace Playbook (ids noted in `from`).
 * All are drafts until an academic reviewer approves them.
 */
import type { ReviewStatus } from './academy';

export type ArticleKind = 'sop' | 'guide' | 'checklist' | 'practice' | 'troubleshooting' | 'communication' | 'workflow' | 'security' | 'errors' | 'terminology';
export const KIND_LABEL: Record<ArticleKind, string> = {
  sop: 'Standard operating procedure', guide: 'Step-by-step guide', checklist: 'Checklist', practice: 'Best practice', troubleshooting: 'Troubleshooting',
  communication: 'Communication example', workflow: 'Workflow example', security: 'Security guideline', errors: 'Common errors and solutions', terminology: 'Business terminology',
};

export interface Article {
  id: string; title: string; kind: ArticleKind; apps: string[];
  /** scenario step keys this article helps with (shown first when that step is the next one) */
  steps?: string[];
  revealsAnswers: boolean; status: ReviewStatus; from?: string;
  body: string[];          // paragraphs; lines starting with "- " are list items
}

export const PLAYBOOK: Article[] = [
  { id: 'sop-import', title: 'SOP: importing a contact file', kind: 'sop', apps: ['crm'], steps: ['import', 'fields'], revealsAnswers: true, status: 'draft',
    body: ['Use this every time a list arrives from outside the CRM.', '- Open the file and check the header row, the delimiter and a sample of rows.', '- CRM > Contacts > Import; choose the file (or the copy in Drive).', '- Map first name, last name, email, company, job title and stage.', '- Keep "Import other columns as custom fields" on.', '- Import, then read every skipped-row reason and keep a note of the source.'] },
  { id: 'chk-clean', title: 'Checklist: a list is clean when…', kind: 'checklist', apps: ['crm'], steps: ['dedupe', 'verify', 'invalid', 'phones', 'names', 'stages', 'dnc'], revealsAnswers: true, status: 'draft',
    body: ['- No duplicate groups remain (Duplicates is empty).', '- Every address has an email status; invalid ones are tagged and excluded.', '- Phones are in +country format.', '- Names are capitalised properly.', '- Nobody on an imported lead list is marked Customer.', '- Every opt-out (old suppression list and Consent column) is on the suppression list.'] },
  { id: 'err-import', title: 'Import errors and how to fix them', kind: 'errors', apps: ['crm'], steps: ['import', 'fields'], revealsAnswers: false, status: 'draft',
    body: ['- "Invalid email": the address is malformed. Fix it at the source or leave it out.', '- "Already exists": the CRM matched an existing contact by email. Update that record instead of creating a new one.', '- Custom data missing: the column was not mapped. Remove the import and repeat with custom fields on.', '- Many duplicates after import: the file had personal and work addresses for the same person. Merge, keeping the work record.'] },
  { id: 'term-crm', title: 'CRM and email terminology', kind: 'terminology', apps: ['crm', 'mail'], revealsAnswers: false, status: 'draft',
    body: ['- ICP (ideal customer profile): the kind of company and role most likely to buy.', '- Segment: contacts selected by rules.', '- Suppression list: addresses that must not receive marketing email.', '- SPF, DKIM, DMARC: DNS records that prove mail from your domain is really yours.', '- Hard bounce: permanent delivery failure (address does not exist). Soft bounce: temporary.', '- Warm-up: raising daily volume gradually on a new mailbox or domain.', '- Reply rate: people who replied ÷ people who received the email.'] },
  { id: 'sec-data', title: 'Customer data: what you may and may not do', kind: 'security', apps: ['crm', 'mail', 'drive'], revealsAnswers: false, status: 'draft', from: 'old Playbook (data requests)',
    body: ['- Export only what the task needs, and only to company systems.', '- Refuse requests to send customer lists to personal or third-party addresses, explain why, and offer a safe alternative.', '- Honour unsubscribe and do-not-contact requests at once.', '- Report a suspected data leak to your manager immediately; do not try to hide or fix it alone.'] },
  { id: 'sec-phish', title: 'Spotting phishing and payment fraud', kind: 'security', apps: ['mail'], revealsAnswers: false, status: 'draft',
    body: ['- Check the real sender address, not just the name.', '- Be suspicious of urgency, secrecy and changed bank details.', '- Verify payment or password requests through a known channel (call the person on a number you already have).', '- Do not click unexpected links or attachments; report them.'] },
  { id: 'gd-dns', title: 'Guide: authenticating a sending domain', kind: 'guide', apps: ['crm'], steps: ['domain', 'auth'], revealsAnswers: true, status: 'draft',
    body: ['- Open Deliverability > Domain and read the three required records.', '- A domain may have only one SPF record: merge includes into one "v=spf1 … ~all" line.', '- Add the DKIM record exactly as given (host and value).', '- Add a DMARC record (start with p=none and a reporting address).', '- Save and wait for the status to show pass for all three.', 'Real-world rule (Gmail email sender guidelines, since February 2024): every sender needs SPF or DKIM; anyone sending more than 5,000 messages a day to Gmail needs SPF, DKIM and DMARC, one-click unsubscribe on marketing mail, and a spam rate kept below 0.1% and never at 0.3% or higher.'] },
  { id: 'pr-volume', title: 'Best practice: sending volume for new mailboxes', kind: 'practice', apps: ['crm'], steps: ['launch', 'volume'], revealsAnswers: false, status: 'draft',
    body: ['A new mailbox has no reputation yet. Receivers watch how much it sends and how people react.', '- Start low and increase gradually over weeks.', '- Send only to verified, relevant contacts.', '- Pause at once if bounces or complaints rise.', 'The numbers in the Lab are a teaching model, not a guarantee of how any real provider behaves.'] },
  { id: 'wf-outreach', title: 'Workflow example: safe outreach sequence', kind: 'workflow', apps: ['crm'], steps: ['workflow'], revealsAnswers: true, status: 'draft',
    body: ['- Trigger: contact enrolled by the campaign.', '- Check the email is valid; stop if not.', '- Check the suppression list; stop if suppressed.', '- Send the first email; wait for a reply (for example 3 business days).', '- Branch on the response: interested → create a deal and a task; objection → task for a personal reply; unsubscribe → suppress and stop; no response → one follow-up, then stop.'] },
  { id: 'cm-objection', title: 'Communication example: answering a price objection', kind: 'communication', apps: ['mail', 'crm'], steps: ['objections', 'replies'], revealsAnswers: false, status: 'draft', from: 'old Playbook pb-reply',
    body: ['Acknowledge, give the fact, lower the risk of the next step, and ask one clear question.', '"Hi Ngozi, that is a fair question. Plans start at $300 a month for up to 20 vehicles, and a 30-day pilot lets you measure the saving before you commit. Would Tuesday at 10:00 your time suit a 20-minute call?"', 'Use the real figures from your own price sheet; never invent discounts or guarantees.'] },
  { id: 'cm-unsub', title: 'Communication example: replying to an opt-out', kind: 'communication', apps: ['mail', 'crm'], steps: ['unsubs'], revealsAnswers: false, status: 'draft',
    body: ['Confirm, apologise briefly, and stop. No sales pitch.', '"Hi Tom, sorry for the unwanted email. I have removed you from our list and you will not hear from us again."', 'Add the address to the suppression list before you reply.'] },
  { id: 'gd-timezone', title: 'Guide: booking a meeting across time zones', kind: 'guide', apps: ['calendar', 'mail'], steps: ['meetings', 'meeting', 'conflict'], revealsAnswers: false, status: 'draft', from: 'old Playbook (booking across time zones)',
    body: ['- Note each person\'s city and working hours.', '- Convert the proposed time for each attendee; mind daylight-saving changes.', '- Offer two options in the guest\'s local time and yours.', '- Create the invite with the guest added, then confirm on the email thread.'] },
  { id: 'pr-triage', title: 'How to triage an inbox', kind: 'practice', apps: ['mail'], revealsAnswers: false, status: 'draft', from: 'old Playbook pb-triage',
    body: ['- Scan everything first: one minute reading senders and subjects.', '- Sort into urgent today, reply this shift, can wait, no action.', '- Answer the urgent pile from the oldest promise to the newest.', '- Write the next step in every reply: who does what by when.'] },
  { id: 'ts-campaign', title: 'Troubleshooting: a campaign with bounces and spam placement', kind: 'troubleshooting', apps: ['crm'], steps: ['pause', 'diag', 'cause', 'clean', 'recover'], revealsAnswers: true, status: 'draft',
    body: ['- Pause the campaign first; investigate second.', '- Read the diagnostics: authentication, list quality, volume, targeting and content each contribute.', '- Fix every cause, not just the largest.', '- Recovery needs time and good behaviour: resume at a low volume after the review.'] },
  { id: 'gd-report', title: 'Guide: a performance summary people trust', kind: 'guide', apps: ['documents', 'crm'], steps: ['report', 'report2'], revealsAnswers: false, status: 'draft',
    body: ['- Use the numbers exactly as the system shows them and say what each one means.', '- Say what worked, what did not, and what you will change.', '- End with the next actions and dates.'] },
];

export interface PlaybookContext { app: string | null; stepKeys: string[]; assessment: boolean }

/** Articles for the current context: those for the next steps first, then the open app, then the rest. Answer-revealing ones are withheld in assessments. */
export function playbookFor(ctx: PlaybookContext) {
  const rank = (a: Article) => (a.steps?.some((s) => ctx.stepKeys.includes(s)) ? 0 : ctx.app && a.apps.includes(ctx.app) ? 1 : 2);
  const visible = PLAYBOOK.filter((a) => !(ctx.assessment && a.revealsAnswers));
  return { articles: [...visible].sort((a, b) => rank(a) - rank(b)), hidden: ctx.assessment ? PLAYBOOK.filter((a) => a.revealsAnswers).length : 0, rank };
}
