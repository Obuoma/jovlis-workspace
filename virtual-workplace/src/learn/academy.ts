/**
 * Academy: contextual learning material for each working application. It complements the lectures
 * (theory) with how the tool is used at work. Every entry is a DRAFT until an academic reviewer approves
 * it (status below); students see drafts only after approval. Lessons are referenced by id only, so no
 * curriculum text is bundled into the public site.
 *
 * Vendor facts are kept general on purpose: where a real product is named, the claim was checked against
 * the vendor's public documentation listed in `sources` (reviewers re-check before approval).
 */
export type ReviewStatus = 'draft' | 'in_review' | 'approved';

export interface AcademyEntry {
  app: string; title: string; status: ReviewStatus;
  lessons: string[];
  what: string; why: string;
  terms: [string, string][];
  features: string[];
  steps: { title: string; items: string[] }[];
  example: string;
  mistakes: string[];
  practices: string[];
  security: string[];
  troubleshooting: [string, string][];
  sources: string[];
}

export const ACADEMY: Record<string, AcademyEntry> = {
  crm: {
    app: 'crm', title: 'CRM: customer records you can trust', status: 'draft',
    lessons: ['crm-operations-m1-l1', 'crm-operations-m1-l4', 'crm-operations-m1-l5', 'crm-operations-m2-l2', 'crm-operations-m2-l4', 'crm-operations-m3-l4', 'virtual-assistance-m8-l4', 'virtual-assistance-m16-l2', 'sales-lead-generation-m17-l3'],
    what: 'A customer relationship management (CRM) system keeps one shared record for every person and company a business deals with: contact details, where they came from, their lifecycle stage, every email, call, meeting, deal and task.',
    why: 'Without a CRM, customer knowledge lives in personal inboxes and spreadsheets. Teams double-contact people, forget follow-ups and cannot report on the pipeline. A clean CRM lets sales, marketing and support see the same truth and lets automations act safely on it.',
    terms: [
      ['Contact', 'One person. Usually identified by email address.'], ['Company (account)', 'The organisation a contact works for. Usually identified by web domain.'],
      ['Lifecycle stage', 'Where the relationship is: subscriber, lead, marketing qualified lead, sales qualified lead, opportunity, customer.'], ['Deal (opportunity)', 'A possible sale with a value, stage and close date.'],
      ['Custom field (property)', 'A field your business adds, such as Industry or Employees.'], ['Deduplication', 'Merging records that describe the same person so history is not split.'],
      ['Suppression list', 'Addresses that must never receive marketing email: unsubscribes, complaints, hard bounces, do-not-contact requests.'], ['Segment (list)', 'A group of contacts defined by rules, used for targeting.'],
    ],
    features: ['Contacts, companies, deals pipeline and tasks', 'CSV import with column mapping and custom fields', 'Duplicate detection and merge', 'Data quality tools: verify emails, tag invalid, standardise phones and names, correct stages', 'Segments, templates, workflows and campaigns (outreach)', 'Deliverability: sending domain, mailbox limits and the suppression list'],
    steps: [
      { title: 'Import a lead file safely', items: ['Open the file first and check the header row and a few rows.', 'CRM > Contacts > Import, choose the file.', 'Map every core field (first name, last name, email, company, title, stage).', 'Keep "Import other columns as custom fields" ticked so Industry, Employees and Country are not lost.', 'Read the import result: skipped rows and their reasons.'] },
      { title: 'Clean before you use the data', items: ['Merge duplicates, keeping the record with the work email and the most data.', 'Verify email addresses and tag the invalid ones so no workflow emails them.', 'Standardise phone numbers to international format (+234...).', 'Fix name capitalisation.', 'Correct lifecycle stages: an imported lead list contains no customers.', 'Add opt-outs to the suppression list.'] },
    ],
    example: 'A trade-fair list of 160 rows arrives from a colleague. After import, 9 rows are skipped (broken emails, exact repeats). Duplicates show the same buyer with a personal and a work address: you keep the work record. Six people had already opted out on the old list: they go on the suppression list before anyone writes a campaign.',
    mistakes: ['Importing without mapping extra columns, then rebuilding them by hand.', 'Emailing before verifying: bounces damage the sending domain.', 'Marking a whole imported list as Customer, which breaks reports and automations.', 'Merging two different people who share a generic address such as info@.', 'Using tags instead of the suppression list, then forgetting to check the tag in a workflow.'],
    practices: ['One owner per record, and a source on every import.', 'Clean, then segment, then send: never the other way round.', 'Keep consent and its source with the contact.', 'Review duplicates weekly, not once a year.', 'Write notes so a colleague can continue the conversation without asking you.'],
    security: ['Customer data is personal data: export only what a task needs and never to a personal account.', 'Treat imported files from outside as untrusted: check them before import.', 'Use roles so only the right people can export or delete.', 'Act on every opt-out at once. The law sets outer limits, not a target: the US CAN-SPAM Act allows at most 10 business days, Gmail expects bulk senders to process unsubscribes within 2 days, and under the UK and EU GDPR and Nigeria\'s NDPA 2023 (section 36) a person can object to direct marketing at any time and the processing must stop.'],
    troubleshooting: [['Rows were skipped', 'Read the reasons in the import result: invalid email syntax, or an email that already exists.'], ['Industry is missing after import', 'The column was not mapped and custom fields were switched off. Delete the imported contacts and import again with custom fields on.'], ['A contact appears twice', 'Open Duplicates and merge; check the merged record keeps notes, deals and tasks.']],
    sources: ['https://knowledge.hubspot.com/import-and-export/import-objects', 'https://knowledge.hubspot.com/records/deduplication-of-records', 'https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/', 'https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business', 'https://support.google.com/a/answer/14229414'],
  },
  mail: {
    app: 'mail', title: 'Mail: professional email at work', status: 'draft',
    lessons: ['virtual-assistance-m1-l1', 'virtual-assistance-m2-l1', 'virtual-assistance-m3-l1', 'virtual-assistance-m3-l2', 'virtual-assistance-m3-l4'],
    what: 'The shared business mailbox where requests arrive and replies leave. In the Lab every message is simulated and only fictional .example addresses are accepted.',
    why: 'Email is where clients and managers give instructions and where commitments are recorded. Clear, accurate replies on the right thread protect the business and save everyone time.',
    terms: [['Thread', 'All messages in one conversation. Reply on it so the history stays together.'], ['Reply all', 'Replies to the sender and everyone in To and Cc.'], ['Cc', 'People who need to know but are not expected to act.'], ['Triage', 'Sorting messages by urgency before answering any.'], ['Template', 'Reusable text with placeholders such as {{name}}.']],
    features: ['Inbox, sent, drafts and labels', 'Reply, reply all and forward on the same thread', 'Templates with placeholders', '"Schedule meeting" links a meeting to the email it came from'],
    steps: [{ title: 'Answer a request well', items: ['Read the whole thread first.', 'Check facts in your documents or CRM before you write.', 'Open with the answer, then the detail.', 'End with one clear next step and a date.', 'Check recipients, attachments and placeholders before sending.'] }],
    example: 'The Managing Director asks you to arrange a meeting with a supplier in London. You check both calendars, reply on the same thread to the supplier with the MD copied, propose a time in both time zones and confirm once they accept.',
    mistakes: ['Starting a new thread so the history is lost.', 'Leaving an unfilled placeholder such as {{name}}.', 'Replying to the wrong person when names are similar.', 'Promising a date nobody agreed.'],
    practices: ['Four to seven lines is normal for a business reply.', 'State times with the time zone.', 'Match the client\'s tone and spelling conventions.', 'If you cannot finish, say when you will.'],
    security: ['Check the sender address, not the display name, before acting on payment or password requests.', 'Do not open unexpected attachments or links: report them.', 'Never forward customer data to personal addresses.'],
    troubleshooting: [['My send was refused', 'The Lab only accepts fictional .example addresses.'], ['The meeting is not linked', 'Use "Schedule meeting" from the email itself, not a new calendar event.']],
    sources: ['https://www.ncsc.gov.uk/collection/phishing-scams'],
  },
  calendar: {
    app: 'calendar', title: 'Calendar: scheduling across time zones', status: 'draft',
    lessons: ['virtual-assistance-m2-l2', 'crm-operations-m4-l3', 'virtual-assistance-m11-l5', 'virtual-assistance-m12-l1'],
    what: 'A shared calendar of meetings, availability and reminders for you and the people you support.',
    why: 'Double bookings and meetings at 3 a.m. for the guest cost trust. A well-kept calendar protects the executive\'s time and the client\'s.',
    terms: [['Busy / free', 'Whether an event blocks time.'], ['Time zone', 'The local clock of each attendee; always state it.'], ['Buffer', 'Free time kept between meetings.'], ['Attendee response', 'Accepted, declined or tentative.']],
    features: ['Week view with conflicts highlighted', 'Display time zone switch', 'Guests with local times', 'Create agenda and follow-up tasks from a meeting'],
    steps: [{ title: 'Book a meeting', items: ['Check the requested window and the meeting length.', 'Find a free slot inside both people\'s working hours.', 'Create the event with the right guests and a clear title.', 'Watch for the red conflict banner.', 'Send the confirmation and prepare the agenda.'] }],
    example: 'A 45-minute meeting between Lagos and London next Tuesday or Wednesday afternoon: Tuesday 15:30 Lagos is 14:30 in London in winter (GMT). From late March to late October London is on British Summer Time and both clocks show 15:30. Lagos does not change its clocks.',
    mistakes: ['Ignoring the guest\'s time zone.', 'Booking exactly back to back with no buffer.', 'Forgetting to add the guest, so no invitation is sent.'],
    practices: ['Name events "Who · Purpose".', 'Attach the agenda to the event.', 'Confirm in writing on the original email thread.'],
    security: ['Do not put confidential details in event titles that others can see.', 'Share calendars with the minimum access needed.'],
    troubleshooting: [['The slot shows a conflict', 'Another busy event overlaps; choose another time or ask the owner.'], ['The guest sees the wrong time', 'Check the event time zone and the guest\'s location.']],
    sources: [],
  },
  documents: {
    app: 'documents', title: 'Documents: agendas, notes and reports', status: 'draft',
    lessons: ['virtual-assistance-m2-l4', 'virtual-assistance-m6-l5', 'virtual-assistance-m11-l2'],
    what: 'An editor for agendas, minutes, reports and summaries, with versions and Drive filing.',
    why: 'Written records turn conversations into decisions and actions others can rely on.',
    terms: [['Agenda', 'The purpose, topics and timings of a meeting, shared before it.'], ['Minutes', 'What was decided, by whom, and the actions with owners and dates.'], ['Version', 'A saved copy you can restore.']],
    features: ['Templates such as the meeting agenda', 'Autosave and named versions', 'File into Drive folders'],
    steps: [{ title: 'Write a useful report', items: ['Start with the conclusion.', 'Use the real numbers from the system, not estimates.', 'List actions with owners and dates.', 'Save it where the team will look for it.'] }],
    example: 'A weekly pipeline report states the number of open deals and their total value exactly as in the CRM, then lists the next follow-ups.',
    mistakes: ['Numbers that do not match the CRM.', 'Actions without an owner or a date.', 'Saving in a personal folder nobody else can find.'],
    practices: ['One page where possible.', 'Same structure every week so changes stand out.'],
    security: ['Remove personal data the reader does not need.', 'Check sharing before sending a link.'],
    troubleshooting: [['I lost an edit', 'Open the versions list and restore.']],
    sources: [],
  },
  drive: {
    app: 'drive', title: 'Drive: files and folders', status: 'draft',
    lessons: ['virtual-assistance-m2-l5'],
    what: 'Shared storage for files and folders, with owners and sharing permissions.',
    why: 'A predictable folder structure means anyone can find the latest version quickly.',
    terms: [['Owner', 'The person who controls a file.'], ['View only', 'Can open, cannot change or move.'], ['Naming convention', 'An agreed pattern such as YYYY-MM-DD Client Topic.']],
    features: ['Folders, move by drag and drop', 'Sharing permissions', 'Trash and restore'],
    steps: [{ title: 'File a document', items: ['Use the agreed folder (for example Meetings).', 'Name it with date, client and topic.', 'Check who it is shared with.'] }],
    example: 'The agenda for the Northwind meeting goes to Drive / Meetings as "2026-12-15 Northwind partnership agenda".',
    mistakes: ['Several "final" copies.', 'Sharing a folder with "anyone with the link" by default.'],
    practices: ['One folder per client or project.', 'Archive, do not delete, finished work.'],
    security: ['Least privilege sharing.', 'Never store passwords in documents.'],
    troubleshooting: [['I cannot move a file', 'It is shared with you as view only: make a copy instead.']],
    sources: [],
  },
  projects: {
    app: 'projects', title: 'Projects: tasks, owners and due dates', status: 'draft',
    lessons: ['virtual-assistance-m6-l1', 'virtual-assistance-m6-l2', 'crm-operations-m10-l1'],
    what: 'Boards of tasks with owners, due dates, dependencies and comments.',
    why: 'Follow-ups that live only in someone\'s head get missed; a task with an owner and a date gets done.',
    terms: [['Task', 'One action with an owner and a due date.'], ['Dependency', 'A task that must finish before another can.'], ['Status', 'To do, in progress, done.']],
    features: ['Board columns by status', 'Due dates, priorities, subtasks', 'Dependencies and comments'],
    steps: [{ title: 'Create follow-up tasks', items: ['Write the task as a verb: "Send proposal to...".', 'Give it an owner and a due date.', 'Link it to the project and, where relevant, the contact.'] }],
    example: 'After the meeting: "Send revised quote to Northwind" (you, Thursday) and "Book site visit" (Amara, next Monday).',
    mistakes: ['Tasks without dates.', 'Vague titles such as "Follow up".'],
    practices: ['Review the board daily.', 'Close tasks as soon as they are done.'],
    security: ['Do not paste customer personal data into task comments unless needed.'],
    troubleshooting: [['I cannot mark a task done', 'It depends on an unfinished task.']],
    sources: [],
  },
};

/** The ten-stage learning sequence. Not every lesson uses every stage (theory-only lessons stop early). */
export const SEQUENCE = [
  ['lecture', 'Lecture and theory'], ['demo', 'Instructor or AI demonstration'], ['watch_build', 'Watch and Build'], ['guided', 'Guided practice'],
  ['independent', 'Independent practice'], ['simulation', 'Workplace simulation'], ['consequences', 'Business consequences'], ['feedback', 'Feedback and correction'],
  ['assessment', 'Formal assessment'], ['evidence', 'Competency and portfolio evidence'],
] as const;
export type Stage = typeof SEQUENCE[number][0];

/** Which stages a lesson uses, and where in the Lab each one happens. */
export interface LessonPath { lesson: string; programme: string; level: number; title: string; stages: Partial<Record<Stage, string>> }
export const LESSON_PATHS: LessonPath[] = [
  {
    lesson: 'crm-operations-m2-l4', programme: 'CR', level: 1, title: 'Importing and cleaning a contact list',
    stages: {
      lecture: 'Lecture materials for this lesson (portal)', demo: 'Watch and Build: Watch', watch_build: 'Watch and Build: Build Along', guided: 'Build Along with step checks',
      independent: 'Watch and Build: Your Turn (different data)', simulation: 'Scenario: Outbound campaign (import and cleaning steps)', consequences: 'Bounces and complaints in the campaign if the list is dirty',
      feedback: 'Step checks, coaching and the assessment breakdown', assessment: 'Scenario in Assessment mode, graded on the server', evidence: 'Submitted assessment record (portfolio entry after reviewer sign-off)',
    },
  },
  {
    lesson: 'sales-lead-generation-m17-l3', programme: 'SA', level: 4, title: 'Verification, suppression and deliverability',
    stages: { lecture: 'Lecture materials (portal)', guided: 'Scenario: Outbound campaign in Guided mode', simulation: 'Scenario: Outbound campaign', consequences: 'Reputation, spam placement and restriction', feedback: 'Campaign diagnostics and coaching', assessment: 'Incident scenario in Assessment mode' },
  },
  {
    lesson: 'virtual-assistance-m2-l2', programme: 'VA', level: 1, title: 'Calendar booking and scheduling',
    stages: { lecture: 'Lecture materials (portal)', guided: 'Assigned task: schedule a meeting for the Managing Director', simulation: 'Executive meeting task with a calendar conflict', feedback: 'Assignment checks and the workplace assistant', assessment: 'Same task in Assessment mode' },
  },
];
