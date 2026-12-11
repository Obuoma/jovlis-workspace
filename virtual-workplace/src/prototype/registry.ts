/**
 * Prototype registry: programmes, plans and applications.
 * Mirrors the shape planned for `lab_registry` (plan section 3). Lesson ids and
 * requirements here are ILLUSTRATIVE until the approved curriculum mappings are imported.
 */
import type { LucideIcon } from 'lucide-react';
import {
  Briefcase, TrendingUp, Megaphone, Users, Workflow, Mail, CalendarDays, FileText, Table2, FolderOpen,
  KanbanSquare, MessagesSquare, BookOpen, LifeBuoy, Wallet, Contact, Search, Database, ShieldCheck,
  Send, PhoneCall, CalendarCheck, BarChart3, Globe, Filter, Crosshair, Tags, Share2, Palette, Store,
  Bot, Sparkles, Code2, Server, Rocket, Plug, Zap, Braces, LineChart,
} from 'lucide-react';

export type ProgrammeCode = 'VA' | 'SA' | 'DM' | 'CR' | 'AI';

export interface Programme {
  code: ProgrammeCode;
  name: string;
  workspace: string;
  icon: LucideIcon;
  /** CSS variable names for the accent fill and accessible text colour */
  accentVar: string;
  accentTextVar: string;
}

export const PROGRAMMES: Programme[] = [
  { code: 'VA', name: 'Virtual Assistance', workspace: 'Executive Workspace', icon: Briefcase, accentVar: '--prog-va', accentTextVar: '--prog-va-text' },
  { code: 'SA', name: 'Sales & Lead Generation', workspace: 'Revenue Workspace', icon: TrendingUp, accentVar: '--prog-sa', accentTextVar: '--prog-sa-text' },
  { code: 'DM', name: 'Digital Marketing', workspace: 'Growth Workspace', icon: Megaphone, accentVar: '--prog-dm', accentTextVar: '--prog-dm-text' },
  { code: 'CR', name: 'CRM & Customer Success', workspace: 'Customer Operations Workspace', icon: Users, accentVar: '--prog-cr', accentTextVar: '--prog-cr-text' },
  { code: 'AI', name: 'Business Automation & AI', workspace: 'Engineering Workspace', icon: Workflow, accentVar: '--prog-ai', accentTextVar: '--prog-ai-text' },
];

export const programme = (code: ProgrammeCode) => PROGRAMMES.find((p) => p.code === code)!;

export type PlanCode = 'starter' | 'professional' | 'advanced' | 'expert' | 'mastery';
export const PLANS: Record<PlanCode, { name: string; level: number; levelName: string; programmes: number }> = {
  starter: { name: 'Starter', level: 1, levelName: 'Beginner', programmes: 1 },
  professional: { name: 'Professional', level: 2, levelName: 'Intermediate', programmes: 1 },
  advanced: { name: 'Advanced', level: 3, levelName: 'Professional', programmes: 1 },
  expert: { name: 'Expert', level: 4, levelName: 'Specialist', programmes: 3 },
  mastery: { name: 'Mastery', level: 5, levelName: 'Master Practitioner', programmes: 5 },
};

export type AppGroup = 'Sales and customers' | 'Marketing and commerce' | 'Business productivity' | 'Automation and AI' | 'Shared services';
export type BuildStatus = 'planned' | 'implemented' | 'tested' | 'production-ready';

export interface AppDef {
  key: string;
  name: string;
  group: AppGroup;
  icon: LucideIcon;
  programmes: ProgrammeCode[];
  minLevel: number;
  /** Illustrative lesson requirement: id + title */
  requiredLesson?: { id: string; title: string };
  requiredCompetency?: string;
  phase: number;
  status: BuildStatus;
}

const app = (a: AppDef) => a;
export const APPS: AppDef[] = [
  app({ key: 'crm', name: 'JOVLIS CRM', group: 'Sales and customers', icon: Contact, programmes: ['SA', 'CR', 'VA', 'DM', 'AI'], minLevel: 1, phase: 2, status: 'planned' }),
  app({ key: 'prospect', name: 'JOVLIS Prospect', group: 'Sales and customers', icon: Search, programmes: ['SA'], minLevel: 1, phase: 2, status: 'planned' }),
  app({ key: 'enrich', name: 'JOVLIS Enrich', group: 'Sales and customers', icon: Database, programmes: ['SA', 'CR'], minLevel: 2, requiredLesson: { id: 'SA-2-03-02', title: 'Enrichment waterfalls' }, phase: 2, status: 'planned' }),
  app({ key: 'verify', name: 'JOVLIS Verify', group: 'Sales and customers', icon: ShieldCheck, programmes: ['SA'], minLevel: 1, requiredLesson: { id: 'SA-1-04-01', title: 'Email verification basics' }, phase: 2, status: 'planned' }),
  app({ key: 'outreach', name: 'JOVLIS Outreach', group: 'Sales and customers', icon: Send, programmes: ['SA', 'DM'], minLevel: 2, requiredLesson: { id: 'SA-2-05-01', title: 'Writing a sequence' }, requiredCompetency: 'Deliverability fundamentals', phase: 5, status: 'planned' }),
  app({ key: 'dialler', name: 'JOVLIS Dialler', group: 'Sales and customers', icon: PhoneCall, programmes: ['SA', 'CR'], minLevel: 1, requiredLesson: { id: 'SA-1-06-02', title: 'Your first cold call' }, phase: 5, status: 'planned' }),
  app({ key: 'booking', name: 'JOVLIS Booking', group: 'Sales and customers', icon: CalendarCheck, programmes: ['SA', 'VA', 'CR'], minLevel: 1, phase: 5, status: 'planned' }),
  app({ key: 'helpdesk', name: 'JOVLIS Helpdesk', group: 'Sales and customers', icon: LifeBuoy, programmes: ['CR', 'VA'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'ads', name: 'JOVLIS Ads Manager', group: 'Marketing and commerce', icon: BarChart3, programmes: ['DM'], minLevel: 2, requiredLesson: { id: 'DM-2-02-01', title: 'Campaign structure' }, phase: 6, status: 'planned' }),
  app({ key: 'site', name: 'JOVLIS Website Builder', group: 'Marketing and commerce', icon: Globe, programmes: ['DM', 'AI'], minLevel: 1, phase: 6, status: 'planned' }),
  app({ key: 'funnel', name: 'JOVLIS Funnel Builder', group: 'Marketing and commerce', icon: Filter, programmes: ['DM', 'SA'], minLevel: 2, phase: 6, status: 'planned' }),
  app({ key: 'pixel', name: 'JOVLIS Pixel Manager', group: 'Marketing and commerce', icon: Crosshair, programmes: ['DM'], minLevel: 2, requiredLesson: { id: 'DM-2-04-03', title: 'How tracking pixels work' }, phase: 6, status: 'planned' }),
  app({ key: 'tags', name: 'JOVLIS Tag Manager', group: 'Marketing and commerce', icon: Tags, programmes: ['DM'], minLevel: 3, phase: 6, status: 'planned' }),
  app({ key: 'social', name: 'JOVLIS Social Studio', group: 'Marketing and commerce', icon: Share2, programmes: ['DM', 'VA'], minLevel: 1, phase: 6, status: 'planned' }),
  app({ key: 'creative', name: 'JOVLIS Creative Studio', group: 'Marketing and commerce', icon: Palette, programmes: ['DM'], minLevel: 1, phase: 6, status: 'planned' }),
  app({ key: 'commerce', name: 'JOVLIS Commerce', group: 'Marketing and commerce', icon: Store, programmes: ['DM'], minLevel: 3, phase: 6, status: 'planned' }),
  app({ key: 'mail', name: 'JOVLIS Mail', group: 'Business productivity', icon: Mail, programmes: ['VA', 'SA', 'DM', 'CR', 'AI'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'calendar', name: 'JOVLIS Calendar', group: 'Business productivity', icon: CalendarDays, programmes: ['VA', 'SA', 'DM', 'CR', 'AI'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'docs', name: 'JOVLIS Documents', group: 'Business productivity', icon: FileText, programmes: ['VA', 'SA', 'DM', 'CR', 'AI'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'sheets', name: 'JOVLIS Sheets', group: 'Business productivity', icon: Table2, programmes: ['VA', 'SA', 'DM', 'CR', 'AI'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'drive', name: 'JOVLIS Drive', group: 'Business productivity', icon: FolderOpen, programmes: ['VA', 'SA', 'DM', 'CR', 'AI'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'projects', name: 'JOVLIS Projects', group: 'Business productivity', icon: KanbanSquare, programmes: ['VA', 'DM', 'CR', 'AI'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'chat', name: 'JOVLIS Team Chat', group: 'Business productivity', icon: MessagesSquare, programmes: ['VA', 'SA', 'DM', 'CR', 'AI'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'workspace', name: 'JOVLIS Workspace', group: 'Business productivity', icon: BookOpen, programmes: ['VA', 'CR', 'AI'], minLevel: 1, phase: 3, status: 'planned' }),
  app({ key: 'finance', name: 'JOVLIS Finance', group: 'Business productivity', icon: Wallet, programmes: ['VA'], minLevel: 2, phase: 3, status: 'planned' }),
  app({ key: 'flow', name: 'JOVLIS Flow', group: 'Automation and AI', icon: Workflow, programmes: ['AI', 'CR'], minLevel: 1, requiredLesson: { id: 'AI-1-03-01', title: 'Triggers and actions' }, phase: 4, status: 'planned' }),
  app({ key: 'connect', name: 'JOVLIS Connect', group: 'Automation and AI', icon: Plug, programmes: ['AI'], minLevel: 2, phase: 4, status: 'planned' }),
  app({ key: 'automate', name: 'JOVLIS Automate', group: 'Automation and AI', icon: Zap, programmes: ['AI', 'VA', 'CR'], minLevel: 1, phase: 4, status: 'planned' }),
  app({ key: 'api', name: 'JOVLIS API Console', group: 'Automation and AI', icon: Braces, programmes: ['AI'], minLevel: 2, requiredLesson: { id: 'AI-2-02-01', title: 'Reading an API reference' }, phase: 4, status: 'planned' }),
  app({ key: 'dbstudio', name: 'JOVLIS Database Studio', group: 'Automation and AI', icon: Server, programmes: ['AI'], minLevel: 3, phase: 7, status: 'planned' }),
  app({ key: 'aistudio', name: 'JOVLIS AI Studio', group: 'Automation and AI', icon: Sparkles, programmes: ['AI', 'DM'], minLevel: 2, phase: 7, status: 'planned' }),
  app({ key: 'agents', name: 'JOVLIS Agent Studio', group: 'Automation and AI', icon: Bot, programmes: ['AI'], minLevel: 4, requiredLesson: { id: 'AI-4-01-01', title: 'Designing a safe agent' }, requiredCompetency: 'Prompt and tool safety', phase: 7, status: 'planned' }),
  app({ key: 'dev', name: 'JOVLIS Developer Studio', group: 'Automation and AI', icon: Code2, programmes: ['AI'], minLevel: 3, phase: 7, status: 'planned' }),
  app({ key: 'deploy', name: 'JOVLIS Deployment Sandbox', group: 'Automation and AI', icon: Rocket, programmes: ['AI'], minLevel: 4, phase: 7, status: 'planned' }),
  app({ key: 'analytics', name: 'JOVLIS Analytics', group: 'Shared services', icon: LineChart, programmes: ['VA', 'SA', 'DM', 'CR', 'AI'], minLevel: 1, phase: 6, status: 'planned' }),
];

export const appByKey = (k: string) => APPS.find((a) => a.key === k);
