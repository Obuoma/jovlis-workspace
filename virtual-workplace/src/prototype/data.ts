/**
 * ILLUSTRATIVE prototype data. Fictional people and companies, reserved .example
 * domains. Never shown in production: the portal reads these values from the database.
 */
import type { StudentBasis } from './entitlements';
import type { ProgrammeCode } from './registry';

export const ILLUSTRATIVE = true;

export const student = {
  firstName: 'Amara',
  fullName: 'Amara Bello',
  initials: 'AB',
};

export const basisByProfile: Record<'beginner' | 'intermediate' | 'specialist', StudentBasis> = {
  beginner: { subscriptionActive: true, plan: 'starter', programmes: ['SA'], completedLessons: new Set(['SA-1-04-01']), competencies: new Set() },
  intermediate: {
    subscriptionActive: true,
    plan: 'professional',
    programmes: ['SA'],
    completedLessons: new Set(['SA-1-04-01', 'SA-1-06-02', 'SA-2-03-02']),
    competencies: new Set(['Prospect research']),
  },
  specialist: {
    subscriptionActive: true,
    plan: 'expert',
    programmes: ['SA', 'CR', 'AI'],
    completedLessons: new Set(['SA-1-04-01', 'SA-1-06-02', 'SA-2-03-02', 'SA-2-05-01', 'AI-1-03-01', 'AI-2-02-01']),
    competencies: new Set(['Prospect research', 'Deliverability fundamentals']),
  },
};

export interface VirtualCompany {
  id: string;
  name: string;
  industry: string;
  role: string;
  scenario: string;
  difficulty: 'Foundation' | 'Intermediate' | 'Advanced';
  status: 'On shift' | 'Paused' | 'Completed';
  programme: ProgrammeCode;
}

export const companies: VirtualCompany[] = [
  { id: 'harbourline', name: 'Harbourline Logistics', industry: 'Freight and logistics', role: 'Sales Development Representative', scenario: 'Q1 outbound push to West African importers', difficulty: 'Intermediate', status: 'On shift', programme: 'SA' },
  { id: 'kestrel', name: 'Kestrel Dental Group', industry: 'Healthcare clinics', role: 'Executive Assistant to the COO', scenario: 'Board week and clinic expansion', difficulty: 'Foundation', status: 'Paused', programme: 'VA' },
  { id: 'brightloom', name: 'Brightloom Skincare', industry: 'Direct-to-consumer retail', role: 'Growth Marketing Associate', scenario: 'Spring product launch', difficulty: 'Intermediate', status: 'Paused', programme: 'DM' },
  { id: 'meridian', name: 'Meridian Software', industry: 'B2B software', role: 'Customer Success Associate', scenario: 'Renewal season and onboarding backlog', difficulty: 'Intermediate', status: 'Paused', programme: 'CR' },
  { id: 'atlasops', name: 'AtlasOps Consulting', industry: 'Operations consulting', role: 'Automation Engineer', scenario: 'Lead routing and reporting automation', difficulty: 'Advanced', status: 'Paused', programme: 'AI' },
];

export const progress = {
  levelPercent: 46,
  programmePercent: 19,
  lessonsCompleted: 23,
  lessonsInLevel: 50,
  competencies: 4,
  competenciesInLevel: 11,
  activeAssignments: 3,
  exercisesCompleted: 31,
  projectsCompleted: 1,
  currentModule: 'Module 3: Researching accounts',
  currentLesson: 'Lesson 4: Building a target account list',
  nextLesson: 'Lesson 5: Qualifying with BANT and MEDDIC',
  resumeAt: '07:42 of 14:10',
};

export interface Task {
  id: string;
  title: string;
  programme: ProgrammeCode;
  lesson: string;
  priority: 'High' | 'Medium' | 'Low';
  due: string;
  status: 'Not started' | 'In progress' | 'Submitted';
  estimate: string;
  appKey: string;
}

export const tasks: Task[] = [
  { id: 't1', title: 'Build a 25-account target list for Harbourline', programme: 'SA', lesson: 'Building a target account list', priority: 'High', due: 'Today, 17:00', status: 'In progress', estimate: '45 min', appKey: 'prospect' },
  { id: 't2', title: 'Qualify 5 inbound leads and log notes in the CRM', programme: 'SA', lesson: 'Qualifying with BANT', priority: 'Medium', due: 'Fri 13 Dec', status: 'Not started', estimate: '30 min', appKey: 'crm' },
  { id: 't3', title: 'Reply to the import manager at Tema Port Supplies', programme: 'SA', lesson: 'Professional follow-up emails', priority: 'Medium', due: 'Mon 16 Dec', status: 'Not started', estimate: '15 min', appKey: 'mail' },
];

export const activity = [
  { id: 'a1', kind: 'lesson', text: 'Completed “Ideal customer profiles”', when: '2 h ago' },
  { id: 'a2', kind: 'competency', text: 'Achieved competency: Prospect research', when: 'Yesterday' },
  { id: 'a3', kind: 'simulation', text: 'Finished a Free Practice run in JOVLIS CRM', when: 'Yesterday' },
  { id: 'a4', kind: 'assessment', text: 'Module 2 assessment: passed, rubric score 78 / 100', when: 'Mon' },
  { id: 'a5', kind: 'message', text: 'Your AI sales manager left feedback on yesterday’s call notes', when: 'Mon' },
];

export const notifications = [
  { id: 'n1', category: 'Assignments', text: 'Target account list is due today at 17:00', unread: true, priority: true },
  { id: 'n2', category: 'AI manager', text: 'Kofi (Sales Manager, Harbourline): “Can you prioritise importers in Tema?”', unread: true, priority: false },
  { id: 'n3', category: 'Academic', text: 'New lesson available: Qualifying with BANT and MEDDIC', unread: false, priority: false },
];
