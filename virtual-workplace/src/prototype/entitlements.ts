/**
 * Prototype of the decision returned by `lab.authorize(feature_key, workspace_id)`
 * (plan section 6). In the portal this runs in Postgres; the interface only renders
 * the answer. Order of checks = order of lock reasons shown to the student.
 */
import { APPS, PLANS, type AppDef, type PlanCode, type ProgrammeCode } from './registry';

export interface StudentBasis {
  subscriptionActive: boolean;
  plan: PlanCode;
  programmes: ProgrammeCode[];
  completedLessons: Set<string>;
  competencies: Set<string>;
}

export type LockReason = 'subscription_inactive' | 'not_enrolled' | 'level_too_low' | 'lesson_incomplete' | 'competency_missing';

export type Decision =
  | { allowed: true }
  | {
      allowed: false;
      reason: LockReason;
      message: string;
      requiredLesson?: { id: string; title: string };
      requiredCompetency?: string;
      requiredLevel?: number;
      upgradePath?: PlanCode;
    };

const planForLevel = (level: number): PlanCode =>
  (Object.entries(PLANS).find(([, p]) => p.level >= level)?.[0] as PlanCode) ?? 'mastery';

export function authorize(app: AppDef, s: StudentBasis): Decision {
  if (!s.subscriptionActive)
    return { allowed: false, reason: 'subscription_inactive', message: 'Your subscription is not active. Reactivate it to keep practising.' };
  if (!app.programmes.some((p) => s.programmes.includes(p)))
    return { allowed: false, reason: 'not_enrolled', message: `${app.name} belongs to a programme you are not enrolled in.` };
  const level = PLANS[s.plan].level;
  if (level < app.minLevel)
    return {
      allowed: false,
      reason: 'level_too_low',
      message: `${app.name} opens at Level ${app.minLevel} (${Object.values(PLANS).find((p) => p.level === app.minLevel)?.levelName}).`,
      requiredLevel: app.minLevel,
      upgradePath: planForLevel(app.minLevel),
    };
  if (app.requiredLesson && !s.completedLessons.has(app.requiredLesson.id))
    return {
      allowed: false,
      reason: 'lesson_incomplete',
      message: `Complete “${app.requiredLesson.title}” to unlock ${app.name}.`,
      requiredLesson: app.requiredLesson,
    };
  if (app.requiredCompetency && !s.competencies.has(app.requiredCompetency))
    return {
      allowed: false,
      reason: 'competency_missing',
      message: `Pass the “${app.requiredCompetency}” assessment to unlock ${app.name}.`,
      requiredCompetency: app.requiredCompetency,
    };
  return { allowed: true };
}

export function partitionApps(s: StudentBasis, programme?: ProgrammeCode) {
  const relevant = APPS.filter((a) => !programme || a.programmes.includes(programme));
  const unlocked: AppDef[] = [];
  const locked: { app: AppDef; decision: Extract<Decision, { allowed: false }> }[] = [];
  for (const a of relevant) {
    const d = authorize(a, s);
    if (d.allowed) unlocked.push(a);
    else locked.push({ app: a, decision: d });
  }
  return { unlocked, locked };
}
