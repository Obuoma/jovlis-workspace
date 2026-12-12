/**
 * The four learning environments (Phase 1). One sign-in, one set of applications; each environment has
 * its own data, assistance and assessment rules. The server copy (lab.environments, lab_env_access) is
 * the authority for who may enter; this copy drives the offline preview and the labels.
 */
import type { EnvInfo, EnvKey } from '../workplace/store';
import type { Mode } from '../sim/types';

export const ENVIRONMENTS: Omit<EnvInfo, 'allowed' | 'reason'>[] = [
  { key: 'learning', name: 'Learning Lab', status: 'active', modes: ['guided', 'free'],
    description: 'Lecture, demonstration, Build Along, Your Turn and independent practice with feedback.',
    assistance: { assistant: true, hints: true, playbook: true, academy: true, step_checklist: true }, assessment: { graded: false, feedback: 'immediate' } },
  { key: 'simulation', name: 'Simulation Lab', status: 'active', modes: ['workplace'],
    description: 'Employment at a fictional company: manager briefs, deadlines, approved datasets and consequences. No step-by-step checklists.',
    assistance: { assistant: 'workplace_only', hints: false, playbook: true, academy: false, step_checklist: false }, assessment: { graded: false, feedback: 'performance_review' } },
  { key: 'project', name: 'Project Lab', status: 'planned', modes: [],
    description: 'Cross-programme team projects with a project manager, roles and shared deliverables. Planned: not open to students yet.',
    assistance: { assistant: 'project_manager', hints: false, playbook: true, academy: false, step_checklist: false }, assessment: { graded: true, feedback: 'individual_and_team' } },
  { key: 'assessment', name: 'Assessment Centre', status: 'active', modes: ['assessment'],
    description: 'Independent, sealed, server-graded assessments. No tutors, hints, Playbook or answer guides.',
    assistance: { assistant: false, hints: false, playbook: false, academy: false, step_checklist: false }, assessment: { graded: true, feedback: 'after_submission', server_graded: true } },
];

export const envOfMode = (m: Mode): EnvKey => (m === 'assessment' ? 'assessment' : m === 'workplace' ? 'simulation' : 'learning');
export const envByKey = (k: string | null | undefined) => ENVIRONMENTS.find((e) => e.key === k);
