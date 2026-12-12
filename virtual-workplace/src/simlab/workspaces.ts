/**
 * Simulation Lab workspaces: what each programme's workplace contains and how far each application
 * has actually been built. Application names and level progressions follow Joy's master prompt
 * (11 Dec 2026, sections 12 to 16). The level at which an application first opens is a PROPOSAL
 * pending the curriculum audit (section 7): access is still decided per feature by the server.
 *
 * Build status uses the ten stages of section 39. A stage is listed only when it is true today.
 */
import type { LucideIcon } from 'lucide-react';
import {
  Mail, CalendarDays, FileText, Table2, FolderOpen, KanbanSquare, MessagesSquare, Video, LifeBuoy, Wallet, Plane, Search,
  Telescope, Globe, Database, ShieldCheck, Send, Share2, PhoneCall, Contact, CalendarCheck, BarChart3, Palette, Newspaper,
  Building2, Megaphone, Globe2, Filter, Crosshair, Tags, Store, LineChart, GitBranch, MessageSquare, FormInput, Zap, HeartHandshake,
  Headphones, Settings2, TrendingUp, Workflow, Plug, Braces, Server, Code2, Sparkles, Bot, AudioLines, BookOpen, Rocket, Activity,
} from 'lucide-react';
import type { ProgrammeCode } from '../prototype/registry';

export const STAGES = [
  ['design', 'Design completed'],
  ['frontend', 'Frontend implemented'],
  ['mock', 'Mock functionality implemented'],
  ['backend', 'Backend connected'],
  ['functional', 'Functional implementation completed'],
  ['curriculum', 'Curriculum connected'],
  ['tests', 'Tests passed'],
  ['approval', 'Awaiting approval'],
  ['production', 'Production ready'],
] as const;
export type Stage = (typeof STAGES)[number][0];

export interface LabApp {
  key: string;
  name: string;
  summary: string;
  icon: LucideIcon;
  /** Proposed first level (pending curriculum audit). */
  level: number;
  /** Section 39 stages reached. Empty means "Not started". */
  stages: Stage[];
  /** Route inside the Simulation Lab when something can be opened. */
  open?: string;
  /** Guided exercise route used by the practice modes, when one exists. */
  exercise?: string;
  /** What exists today, in plain words. */
  note?: string;
}

export interface Workspace {
  code: ProgrammeCode;
  /** Section 10 programme accent. */
  accent: string;
  company: string;
  role: string;
  responsibilities: Record<number, string[]>;
  apps: LabApp[];
  scenario: { title: string; steps: string[] };
}

/** Stages reached by the Milestone 1 applications (12 Dec 2026). */
const M1: Stage[] = ['design', 'frontend', 'mock', 'backend', 'functional', 'tests'];

const app = (key: string, name: string, summary: string, icon: LucideIcon, level: number, extra: Partial<LabApp> = {}): LabApp =>
  ({ key, name, summary, icon, level, stages: [], ...extra });

export const WORKSPACES: Record<ProgrammeCode, Workspace> = {
  VA: {
    code: 'VA', accent: '#38BDF8', company: 'Kestrel & Vine Holdings (fictional)', role: 'Executive Assistant to the Managing Director',
    responsibilities: {
      1: ['Professional email', 'Calendar management', 'Documents', 'File organisation', 'Basic research', 'Data entry'],
      2: ['Project management', 'Customer support', 'Social media scheduling', 'Advanced spreadsheets', 'Basic CRM'],
      3: ['Executive communication', 'Strategic scheduling', 'Travel planning', 'Team coordination', 'Business administration'],
      4: ['Financial administration', 'Advanced CRM administration', 'Business intelligence', 'Operational reporting', 'Administrative automation'],
      5: ['AI-powered executive assistance', 'International client operations', 'Agency management', 'Team leadership', 'Complete virtual office management'],
    },
    apps: [
      app('va.mail', 'JOVLIS Mail', 'Professional email with folders, labels and templates.', Mail, 1, { stages: M1, open: '/app/mail', note: 'Inbox, sent, drafts, archive, trash and custom folders; threads; compose, reply, reply all, forward; templates with placeholders; attachments from Drive; search; scripted replies from fictional people; schedule a meeting or create tasks from an email. Mail only reaches .example addresses.' }),
      app('va.calendar', 'JOVLIS Calendar', 'Schedules, availability and meeting requests.', CalendarDays, 1, { stages: M1, open: '/app/calendar', note: "Day, week and month views; create, edit, delete; time zones with each guest's local time; simulated invitations; daily or weekly recurrence; conflict detection; agenda and follow-up tasks from a meeting." }),
      app('va.documents', 'JOVLIS Documents', 'Agendas, minutes, letters and reports.', FileText, 1, { stages: M1, open: '/app/documents', note: 'Rich-text editor (headings, bold, italic, underline, strike, lists, tables), six templates including meeting agenda and SOP, autosave, version history with restore, read-only shared documents with make-a-copy, saved into Drive folders.' }),
      app('va.sheets', 'JOVLIS Sheets', 'Data entry, trackers and formulas.', Table2, 1),
      app('va.drive', 'JOVLIS Drive', 'File organisation and sharing.', FolderOpen, 1, { stages: M1, open: '/app/drive', note: 'Folders, new documents, uploads up to 800 KB, previews (images, text, CSV, PDF), rename, move (menu or drag and drop), copy, trash and restore, search, recent, starred, shared with me (view-only respected), storage usage.' }),
      app('va.research', 'JOVLIS Research', 'Desk research in a synthetic web.', Search, 1),
      app('va.projects', 'JOVLIS Projects', 'Boards, tasks and deadlines.', KanbanSquare, 1, { stages: M1, open: '/app/projects', note: 'Projects, Kanban board with drag and drop, list view, my tasks, subtasks, due dates, priorities, assignees from the fictional team, dependencies that block completion, comments, links back to the email or meeting.' }),
      app('va.chat', 'JOVLIS Team Chat', 'Channels and direct messages with colleagues.', MessagesSquare, 2),
      app('va.helpdesk', 'JOVLIS Helpdesk', 'Customer support tickets.', LifeBuoy, 2),
      app('va.meetings', 'JOVLIS Meetings', 'Meeting rooms, agendas and minutes.', Video, 3),
      app('va.travel', 'JOVLIS Travel Desk', 'Itineraries and bookings with fictional suppliers.', Plane, 3),
      app('va.finance', 'JOVLIS Finance', 'Expenses, invoices and petty cash.', Wallet, 4),
      app('va.vault', 'JOVLIS Credential Vault', 'Fictional secret manager: references, scopes, expiry, rotation, revocation and audit log.', ShieldCheck, 1, { stages: M1, open: '/app/vault', note: 'Fictional credentials only: no secret value is ever stored. Workflow steps use vault references; raw keys are refused. Create, rotate, revoke, expiry, scopes, environment variable names and audit log.' }),
    ],
    scenario: { title: 'Schedule a meeting for an executive', steps: ['Review the executive\'s email request', 'Check calendar availability', 'Schedule the meeting', 'Create an agenda', 'Send an internal confirmation', 'Create follow-up tasks', 'Update the project board'] },
  },
  SA: {
    code: 'SA', accent: '#B5FA48', company: 'Brightwell Logistics (fictional)', role: 'Sales Development Representative',
    responsibilities: {
      1: ['ICP fundamentals', 'Basic prospect research', 'Lead qualification', 'Professional messaging', 'Basic sales tracking'],
      2: ['CRM management', 'Prospecting databases', 'Social selling', 'Data verification', 'Discovery calls'],
      3: ['Sales funnels', 'Negotiation', 'Advanced calling', 'Account management', 'Sales reporting'],
      4: ['Advanced enrichment', 'Email infrastructure', 'Multichannel campaigns', 'Intent-based prospecting', 'Sales automation'],
      5: ['Go-to-market engineering', 'AI-powered sales development', 'Enterprise account-based marketing', 'Revenue intelligence', 'Outbound department management'],
    },
    apps: [
      app('sa.prospect', 'JOVLIS Prospect', 'Search fictional companies and people by ICP.', Telescope, 1),
      app('sa.browser', 'JOVLIS Research Browser', 'A synthetic internet for account research.', Globe, 1),
      app('sa.crm', 'JOVLIS Sales CRM', 'Deals, stages and sales activity.', Contact, 1, { stages: M1, open: '/app/crm', note: 'Uses the shared JOVLIS CRM (contacts, companies, deals pipeline). Sales-specific views (sequences, call logging, forecasts) are not built yet.' }),
      app('sa.analytics', 'JOVLIS Sales Analytics', 'Pipeline and activity reporting.', BarChart3, 1),
      app('sa.enrich', 'JOVLIS Enrich', 'Enrichment tables for prospect lists.', Database, 2),
      app('sa.verify', 'JOVLIS Verify', 'Email and phone verification on synthetic records.', ShieldCheck, 2),
      app('sa.outreach', 'JOVLIS Outreach', 'Internal-only email sequences with simulated replies.', Send, 2),
      app('sa.social', 'JOVLIS Social Selling', 'Simulated professional network profiles and messages.', Share2, 2),
      app('sa.voice', 'JOVLIS Voice', 'Calls with AI prospects. Never dials real numbers.', PhoneCall, 2),
      app('sa.booking', 'JOVLIS Booking', 'Meeting booking pages.', CalendarCheck, 2),
    ],
    scenario: { title: 'Book a meeting from a cold prospect list', steps: ['Define an ICP', 'Search fictional companies', 'Create a prospect list', 'Enrich contacts', 'Verify email records', 'Create an outreach sequence', 'Receive simulated replies', 'Hold an internal AI call', 'Book a meeting', 'Update the CRM pipeline'] },
  },
  DM: {
    code: 'DM', accent: '#A78BFA', company: 'Sahel Botanicals (fictional)', role: 'Digital Marketing Executive',
    responsibilities: {
      1: ['Marketing fundamentals', 'Content creation', 'Social media', 'Email marketing', 'Basic analytics'],
      2: ['Websites and landing pages', 'Advertising campaigns', 'SEO', 'Tracking fundamentals', 'Conversion optimisation'],
      3: ['Integrated campaigns', 'Growth experiments', 'Brand strategy', 'Performance reporting', 'Agency operations'],
      4: ['Advanced websites', 'Marketing attribution', 'Media buying', 'E-commerce funnels', 'Automated customer journeys'],
      5: ['Full-stack growth marketing', 'AI marketing systems', 'Advanced forecasting', 'Agency management', 'Integrated marketing campaigns'],
    },
    apps: [
      app('dm.social', 'JOVLIS Social Studio', 'Plan and schedule posts to simulated channels.', Share2, 1),
      app('dm.creative', 'JOVLIS Creative Studio', 'Design social and ad creatives.', Palette, 1),
      app('dm.email', 'JOVLIS Email Marketing', 'Lists, campaigns and newsletters to fictional audiences.', Newspaper, 1),
      app('dm.analytics', 'JOVLIS Marketing Analytics', 'Traffic, conversions and campaign reports.', LineChart, 1),
      app('dm.website', 'JOVLIS Website Builder', 'Drag-and-drop pages on a sandbox domain.', Globe2, 2),
      app('dm.funnel', 'JOVLIS Funnel Builder', 'Multi-step funnels with forms.', Filter, 2),
      app('dm.ads', 'JOVLIS Ads Manager', 'Simulated social ad campaigns with a fictional budget.', Megaphone, 2),
      app('dm.search', 'JOVLIS Search Ads', 'Simulated keyword campaigns.', Search, 2),
      app('dm.seo', 'JOVLIS SEO Studio', 'Keyword research and on-page audits.', Telescope, 2),
      app('dm.pixel', 'JOVLIS Pixel Manager', 'Sandbox tracking events.', Crosshair, 2),
      app('dm.tags', 'JOVLIS Tag Manager', 'Tags, triggers and variables.', Tags, 2),
      app('dm.business', 'JOVLIS Business Manager', 'Ad accounts, pages and permissions.', Building2, 2),
      app('dm.commerce', 'JOVLIS Commerce', 'A sandbox shop with fictional orders.', Store, 4),
    ],
    scenario: { title: 'Launch and measure a lead campaign', steps: ['Create a landing page', 'Add a form', 'Install a sandbox tracking pixel', 'Configure a simulated ad campaign', 'Generate fictional visitor activity', 'Capture leads', 'Track conversions', 'Review campaign performance'] },
  },
  CR: {
    code: 'CR', accent: '#2DD4BF', company: 'Harbourline Telecom (fictional)', role: 'CRM & Customer Success Associate',
    responsibilities: {
      1: ['CRM fundamentals', 'Contacts and companies', 'Basic pipelines', 'Data hygiene', 'Communication', 'Basic reporting'],
      2: ['Customer onboarding', 'Retention', 'Customer success playbooks', 'Segmentation', 'Advanced CRM configuration'],
      3: ['Enterprise CRM concepts', 'Revenue operations', 'CRM implementation', 'Integrations', 'Team management'],
      4: ['CRM administration', 'Custom objects', 'Omnichannel communications', 'Advanced workflows', 'Data migration', 'Governance and security'],
      5: ['Enterprise CRM architecture', 'AI-powered customer success', 'Revenue intelligence', 'CRM consulting', 'Complete CRM implementations'],
    },
    apps: [
      app('cr.crm', 'JOVLIS CRM', 'Contacts, companies, lifecycle stages and notes.', Contact, 1, {
        stages: M1, open: '/app/crm', exercise: '/practice/crm.contact_types.v1',
        note: 'Contacts, companies and association, lifecycle stages, tags, custom fields, notes, contact tasks, deals with a drag-and-drop pipeline, search and filters, sorting, bulk tag and delete, CSV import with column mapping and CSV export, duplicate detection and merge, activity history built from real records. The earlier guided classification exercise is still in Guided Practice.',
      }),
      app('cr.pipelines', 'JOVLIS Pipelines', 'Deal stages and forecasting.', GitBranch, 1),
      app('cr.conversations', 'JOVLIS Conversations', 'A unified inbox for simulated channels.', MessageSquare, 1),
      app('cr.calendars', 'JOVLIS Calendars', 'Booking calendars and appointments.', CalendarDays, 1, { stages: M1, open: '/app/calendar', note: 'Uses the shared JOVLIS Calendar (appointments, availability, conflicts, invitations). Public booking pages are not built yet.' }),
      app('cr.forms', 'JOVLIS Forms', 'Forms and surveys that create records.', FormInput, 2),
      app('cr.workflow', 'JOVLIS Workflow', 'A CRM automation builder.', Zap, 2),
      app('cr.success', 'JOVLIS Customer Success', 'Onboarding, health scores and playbooks.', HeartHandshake, 2),
      app('cr.service', 'JOVLIS Service Desk', 'Tickets, SLAs and knowledge base.', Headphones, 2),
      app('cr.admin', 'JOVLIS CRM Administration', 'Fields, custom objects, users and permissions.', Settings2, 2),
      app('cr.revops', 'JOVLIS Revenue Operations', 'Revenue reporting and forecasting.', TrendingUp, 3),
    ],
    scenario: { title: 'Run customer operations for a new account', steps: ['Import contacts', 'Clean duplicate records', 'Create a pipeline', 'Configure a form', 'Create a workflow', 'Assign opportunities', 'Manage customer onboarding', 'Resolve a support ticket', 'Generate a customer operations report'] },
  },
  AI: {
    code: 'AI', accent: '#FBBF24', company: 'Nimbus Freight Systems (fictional)', role: 'Automation Engineer',
    responsibilities: {
      1: ['Automation fundamentals', 'Simple trigger-action workflows', 'Basic data mapping', 'Business task automation'],
      2: ['Multi-step workflows', 'Conditional logic', 'AI business tools', 'Marketing automation', 'Business systems'],
      3: ['APIs', 'Webhooks', 'Custom integrations', 'Node-based workflows', 'AI workflow agents', 'Authentication fundamentals'],
      4: ['AI product design', 'LLM integrations', 'Voice AI systems', 'Databases and SQL', 'Backend systems', 'Reliability and security'],
      5: ['AI systems architecture', 'Advanced RAG', 'Multi-agent systems', 'AI application development', 'Deployment', 'Team leadership'],
    },
    apps: [
      app('ai.automate', 'JOVLIS Automate', 'Beginner trigger-action automations.', Zap, 1),
      app('ai.connect', 'JOVLIS Connect', 'Visual multi-step scenarios.', Plug, 2),
      app('ai.studio', 'JOVLIS AI Studio', 'Prompting and AI steps, with usage limits.', Sparkles, 2),
      app('ai.flow', 'JOVLIS Flow', 'Node-based workflows with executions and logs.', Workflow, 3),
      app('ai.api', 'JOVLIS API Console', 'Requests, collections and mock endpoints.', Braces, 3),
      app('ai.agents', 'JOVLIS Agent Studio', 'Tool-using AI agents in a sandbox.', Bot, 3),
      app('ai.db', 'JOVLIS Database Studio', 'An isolated database per student with SQL.', Server, 4),
      app('ai.dev', 'JOVLIS Developer Studio', 'A code editor with sandboxed execution.', Code2, 4),
      app('ai.voice', 'JOVLIS Voice AI Studio', 'Voice agents tested in the browser only.', AudioLines, 4),
      app('ai.knowledge', 'JOVLIS Knowledge Studio', 'Documents, chunking and retrieval.', BookOpen, 4),
      app('ai.monitoring', 'JOVLIS Monitoring', 'Execution history, errors and alerts.', Activity, 4),
      app('ai.deploy', 'JOVLIS Deployment Sandbox', 'Deploy to an internal sandbox, never the public internet.', Rocket, 5),
    ],
    scenario: { title: 'Build a lead intake automation', steps: ['Create a webhook trigger', 'Receive JSON data', 'Validate the data', 'Transform fields', 'Call an internal API', 'Write to an isolated database', 'Run an AI classification step', 'Apply conditional logic', 'Create a CRM record', 'Send an internal notification', 'Review execution logs', 'Handle a deliberate error'] },
  },
};

export const statusLabel = (a: LabApp) => {
  if (a.stages.length === 0) return 'Not started';
  const last = STAGES.filter(([k]) => a.stages.includes(k)).pop()!;
  return last[1];
};
export const isOpenable = (a: LabApp) => !!a.open;
