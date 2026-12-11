/**
 * Shared application registry (one set of apps for all programmes).
 * Keys match lab_registry.applications in the database. Which app a student may use, and why
 * it is locked, is decided by the server (lab_private.authorize); nothing here grants access.
 * No curriculum content lives in this public repository.
 */
import type { LucideIcon } from 'lucide-react';
import {
  Briefcase, TrendingUp, Megaphone, Users, Workflow, Mail, CalendarDays, FileText, Table2, FolderOpen,
  KanbanSquare, BookOpen, LifeBuoy, Wallet, Contact, Search, Database, ShieldCheck, Send, PhoneCall,
  CalendarCheck, BarChart3, Globe, Filter, Crosshair, Tags, Share2, Palette, Store, Bot, Sparkles, Code2,
  Server, Plug, Zap, Braces, LineChart, Video, MousePointerClick, FormInput, Newspaper, Telescope,
} from 'lucide-react';

export type ProgrammeCode = 'VA' | 'SA' | 'DM' | 'CR' | 'AI';

export interface Programme {
  code: ProgrammeCode;
  name: string;
  /** The programme's workspace identity (Joy, 11 Dec 2026). */
  workspace: string;
  icon: LucideIcon;
  accentVar: string;
  accentTextVar: string;
  /** One line on what the workspace is for. */
  tagline: string;
  /** Art direction for the hero photograph (to be sourced from a licensed library). */
  photo: string;
  /** Visual personality of the dashboard hero. */
  motif: 'ledger' | 'signal' | 'canvas' | 'orbit' | 'blueprint';
}

export const PROGRAMMES: Programme[] = [
  { code: 'VA', name: 'Virtual Assistance', workspace: 'Executive Workspace', icon: Briefcase, accentVar: '--prog-va', accentTextVar: '--prog-va-text',
    tagline: 'Run an executive\'s inbox, calendar, travel and documents with calm precision.', motif: 'ledger',
    photo: 'A Nigerian executive assistant at a bright, tidy desk in Lagos, laptop and planner open, mid-call with a client abroad. Natural light, calm and composed.' },
  { code: 'SA', name: 'Sales & Lead Generation', workspace: 'Revenue Command Centre', icon: TrendingUp, accentVar: '--prog-sa', accentTextVar: '--prog-sa-text',
    tagline: 'Find, qualify and win customers with a disciplined pipeline.', motif: 'signal',
    photo: 'A Ghanaian sales development rep with a headset, energetic mid-conversation, pipeline board softly out of focus behind. Modern open-plan office.' },
  { code: 'DM', name: 'Digital Marketing', workspace: 'Growth Studio', icon: Megaphone, accentVar: '--prog-dm', accentTextVar: '--prog-dm-text',
    tagline: 'Plan, launch and measure campaigns that grow a brand.', motif: 'canvas',
    photo: 'Two young African marketers reviewing a campaign storyboard on a large screen in a creative studio, sticky notes and colour swatches nearby.' },
  { code: 'CR', name: 'CRM & Customer Success', workspace: 'Customer Operations Centre', icon: Users, accentVar: '--prog-cr', accentTextVar: '--prog-cr-text',
    tagline: 'Keep every customer record clean and every relationship moving forward.', motif: 'orbit',
    photo: 'A Kenyan customer success manager on a video call, warm smile, CRM dashboard visible on a second monitor. Professional, reassuring.' },
  { code: 'AI', name: 'Business Automation & AI', workspace: 'Automation Engineering Studio', icon: Workflow, accentVar: '--prog-ai', accentTextVar: '--prog-ai-text',
    tagline: 'Design, build and operate reliable automations and AI systems.', motif: 'blueprint',
    photo: 'A South African automation engineer at a dual-monitor setup sketching a workflow diagram on glass; code and flow nodes on screen. Focused, technical.' },
];
export const programme = (code: ProgrammeCode) => PROGRAMMES.find((p) => p.code === code)!;

export type PlanCode = 'starter' | 'professional' | 'advanced' | 'expert' | 'mastery';
/** Official plans (Joy, 11 Dec 2026). Display only: billing amounts come from the payment provider. */
export const PLANS: Record<PlanCode, { name: string; level: number; levelName: string; programmes: number; monthlyUsd: number; annualDiscountPct: number }> = {
  starter: { name: 'Starter', level: 1, levelName: 'Beginner', programmes: 1, monthlyUsd: 19.99, annualDiscountPct: 10 },
  professional: { name: 'Professional', level: 2, levelName: 'Intermediate', programmes: 1, monthlyUsd: 34.99, annualDiscountPct: 15 },
  advanced: { name: 'Advanced', level: 3, levelName: 'Professional', programmes: 1, monthlyUsd: 49.99, annualDiscountPct: 20 },
  expert: { name: 'Expert', level: 4, levelName: 'Specialist', programmes: 3, monthlyUsd: 79.99, annualDiscountPct: 25 },
  mastery: { name: 'Mastery', level: 5, levelName: 'Master Practitioner', programmes: 5, monthlyUsd: 99.99, annualDiscountPct: 30 },
};

export type AppGroup = 'Communication' | 'Sales and customers' | 'Marketing and commerce' | 'Data and research' | 'Automation and AI' | 'Workplace';
export type BuildStatus = 'planned' | 'in_development' | 'implemented' | 'tested' | 'awaiting_approval' | 'production_ready';

export interface AppDef { key: string; name: string; group: AppGroup; icon: LucideIcon; status: BuildStatus }

const a = (key: string, name: string, group: AppGroup, icon: LucideIcon, status: BuildStatus = 'planned'): AppDef => ({ key, name, group, icon, status });
export const APPS: AppDef[] = [
  a('mail', 'Mail', 'Communication', Mail), a('calendar', 'Calendar', 'Communication', CalendarDays),
  a('meetings', 'Meetings', 'Communication', Video), a('voice', 'Voice & Dialler', 'Communication', PhoneCall),
  a('booking', 'Booking', 'Communication', CalendarCheck), a('connect', 'Connect', 'Communication', Plug),
  a('crm', 'CRM', 'Sales and customers', Contact, 'in_development'), a('prospect', 'Prospect', 'Sales and customers', Search),
  a('enrich', 'Enrich', 'Sales and customers', Database), a('verify', 'Verify', 'Sales and customers', ShieldCheck),
  a('outreach', 'Outreach', 'Sales and customers', Send), a('helpdesk', 'Helpdesk', 'Sales and customers', LifeBuoy),
  a('ads', 'Ads Manager', 'Marketing and commerce', BarChart3), a('social', 'Social Studio', 'Marketing and commerce', Share2),
  a('seo', 'SEO', 'Marketing and commerce', Telescope), a('email_marketing', 'Email Marketing', 'Marketing and commerce', Newspaper),
  a('funnel', 'Funnel Builder', 'Marketing and commerce', Filter), a('website_builder', 'Website Builder', 'Marketing and commerce', Globe),
  a('creative', 'Creative Studio', 'Marketing and commerce', Palette), a('pixel', 'Pixel Manager', 'Marketing and commerce', Crosshair),
  a('tag_manager', 'Tag Manager', 'Marketing and commerce', Tags), a('forms', 'Forms', 'Marketing and commerce', FormInput),
  a('commerce', 'Commerce', 'Marketing and commerce', Store),
  a('analytics', 'Analytics', 'Data and research', LineChart), a('sheets', 'Sheets', 'Data and research', Table2),
  a('database_studio', 'Database Studio', 'Data and research', Server), a('research', 'Research', 'Data and research', Search),
  a('finance', 'Finance', 'Data and research', Wallet),
  a('ai_studio', 'AI Studio', 'Automation and AI', Sparkles), a('agent_studio', 'Agent Studio', 'Automation and AI', Bot),
  a('automation', 'Automation', 'Automation and AI', Zap), a('automate', 'Automate', 'Automation and AI', MousePointerClick),
  a('flow', 'Flow', 'Automation and AI', Workflow), a('api_console', 'API Console', 'Automation and AI', Braces),
  a('developer_studio', 'Developer Studio', 'Automation and AI', Code2),
  a('workspace', 'Workspace', 'Workplace', BookOpen), a('projects', 'Projects', 'Workplace', KanbanSquare),
  a('documents', 'Documents', 'Workplace', FileText), a('drive', 'Drive', 'Workplace', FolderOpen),
];
export const appByKey = (k: string) => APPS.find((x) => x.key === k);
