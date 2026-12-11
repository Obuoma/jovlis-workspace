/**
 * In-browser stand-in for the Simulation Lab RPCs, used by the offline prototype and unit tests.
 * It follows the same rules as lab_private.authorize and the lab_* functions, over a small
 * PLACEHOLDER fixture. Lesson titles here are deliberately generic: real titles come only from
 * the curriculum in the database, never from this public repository.
 */
import type { Check, Contact, Dashboard, Decision, LabApi, LabError, Lesson, PracticeMode, Result, Session, Stage, Submission } from './api';
import { PLANS, type PlanCode } from '../prototype/registry';

interface FixtureLesson { id: string; title: string; programme: string; level: number; module: number; position: number; app: string; features: string[]; requires?: string }
const L = (n: number, features: string[]): FixtureLesson => ({
  id: `crm-operations-m1-l${n}`, title: `CRM Level 1, module 1, lesson ${n} (placeholder title)`, programme: 'CR', level: 1, module: 1, position: n, app: 'crm',
  features, requires: n > 1 ? `crm-operations-m1-l${n - 1}` : undefined,
});
export const FIXTURE: FixtureLesson[] = [L(1, ['crm.read']), L(2, ['crm.schema']), L(3, ['crm.read']), L(4, ['crm.contacts']), L(5, ['crm.lifecycle'])];
const KNOWN_FEATURES = new Set(['crm.read', 'crm.schema', 'crm.contacts', 'crm.lifecycle', 'crm.pipelines', 'mail.compose', 'sheets.formulas']);
const EXERCISE = {
  key: 'crm.contact_types.v1', lesson: 'crm-operations-m1-l4', app: 'crm', feature: 'crm.contacts', competency: { key: 'cr.contact_types', name: 'Record and classify contacts by lifecycle stage' },
  title: 'Classify a new enquiry in the CRM',
  instructions: {
    brief: 'A fictional company has sent an enquiry. Record the person in the practice CRM and classify them correctly.',
    steps: ['Create a contact for the enquiry using a fictional .example email address.', 'Set the lifecycle stage you think fits on first contact.', 'After the discovery call, update the same contact to the stage that now applies.', 'Submit the exercise for feedback.'],
    safety: 'Practice data only. Nothing is sent to anyone.',
  },
};
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.example$/;

export interface MockProfile { signedIn: boolean; active: boolean; plan: PlanCode; programmes: string[] }

interface SessionRow { id: string; mode: PracticeMode; status: 'open' | 'submitted' | 'reset'; result?: Submission }
interface Ev { type: string; at: string; payload: Record<string, unknown> }

const fail = <T,>(reason: string, message: string, extra: Partial<LabError> = {}): Result<T> => ({ ok: false, error: { reason, message, ...extra } });
let seq = 0;
const uid = () => `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;

export class MockLabApi implements LabApi {
  readonly kind = 'mock' as const;
  completed = new Set<string>();
  competencies = new Map<string, string>();
  sessions = new Map<string, SessionRow>();
  contacts = new Map<string, Contact>();
  events: Ev[] = [];
  audit: { action: string; target: string; detail: unknown }[] = [];
  constructor(public profile: MockProfile = { signedIn: true, active: true, plan: 'starter', programmes: ['CR'] }) {}

  private maxLevel(programme: string) {
    const p = this.profile;
    if (!p.active) return 0;
    if (PLANS[p.plan].programmes >= 5 || p.programmes.includes(programme)) return PLANS[p.plan].level;
    return 0;
  }
  private emit(type: string, payload: Record<string, unknown>) { this.events.unshift({ type, at: new Date().toISOString(), payload }); }

  authorize(feature: string): Decision {
    const deny = (reason: string, message: string, extra: Partial<LabError> = {}): Decision => ({ allowed: false, reason, message, ...extra });
    if (!this.profile.signedIn) return deny('not_signed_in', 'Sign in to use the Simulation Lab.');
    if (!KNOWN_FEATURES.has(feature)) return deny('unknown_feature', 'This feature is not in the application registry.');
    if (!this.profile.active) return deny('subscription_inactive', 'Your subscription is not active. Reactivate it to keep practising.');
    const granting = FIXTURE.filter((l) => l.features.includes(feature));
    if (!granting.length) return deny('feature_not_mapped', 'This feature is not unlocked by any published lesson yet.');
    const enrolled = granting.filter((l) => this.maxLevel(l.programme) > 0);
    if (!enrolled.length) return deny('not_enrolled', 'This feature belongs to a programme you are not enrolled in.');
    const reachable = enrolled.filter((l) => l.level <= this.maxLevel(l.programme));
    if (!reachable.length) return deny('level_too_low', `This feature opens at Level ${enrolled[0].level}.`, { required_level: enrolled[0].level });
    const done = reachable.find((l) => this.completed.has(l.id));
    if (!done) {
      const l = reachable[0];
      return deny('lesson_incomplete', `Complete "${l.title}" to unlock this feature.`, { required_lesson: { id: l.id, title: l.title, level: l.level, module: l.module, position: l.position } });
    }
    return { allowed: true, unlocked_by: done.id };
  }
  private gate<T>(feature: string): Result<T> | null {
    const d = this.authorize(feature);
    if (d.allowed) return null;
    const { allowed: _a, ...err } = d;
    this.audit.push({ action: 'authorize', target: feature, detail: err });
    return { ok: false, error: err as LabError };
  }

  async dashboard(): Promise<Result<Dashboard>> {
    if (!this.profile.signedIn) return fail('not_signed_in', 'Sign in first.');
    const ents = ['VA', 'SA', 'DM', 'CR', 'AI'].filter((p) => this.maxLevel(p) > 0);
    const subs = [...this.sessions.values()];
    return {
      ok: true,
      curriculum: { id: 'mock', label: 'Placeholder fixture (offline prototype)', state: 'published', is_test_fixture: true },
      entitlements: ents.map((p) => ({ programme: p, name: p, max_level: this.maxLevel(p), level_name: '', source: `subscription:${this.profile.plan}` })),
      subscription: this.profile.signedIn ? { plan: this.profile.plan, plan_name: PLANS[this.profile.plan].name, status: this.profile.active ? 'active' : 'expired', interval: 'month', period_end: '' } : null,
      progress: ents.includes('CR') ? [{ programme: 'CR', level: 1, completed: FIXTURE.filter((l) => this.completed.has(l.id)).length, total: FIXTURE.length }] : [],
      completed_lessons: [...this.completed],
      competencies: [...this.competencies].map(([key, at]) => ({ key, name: EXERCISE.competency.name, provisional: true, achieved_at: at })),
      practice: { total: subs.length, submitted: subs.filter((s) => s.status === 'submitted').length, passed: subs.filter((s) => s.result?.passed).length },
      recent_activity: this.events.slice(0, 10),
      exercises: [{ key: EXERCISE.key, title: EXERCISE.title, lesson_id: EXERCISE.lesson, app: EXERCISE.app, decision: this.authorize(EXERCISE.feature) }],
    };
  }

  async lesson(id: string): Promise<Result<Lesson>> {
    const l = FIXTURE.find((x) => x.id === id);
    if (!l) return fail('not_found', 'Lesson is not in the published curriculum.');
    const pre = l.requires ? FIXTURE.find((x) => x.id === l.requires)! : undefined;
    return {
      ok: true, lesson_id: l.id, title: l.title, programme: l.programme, level: l.level, module: l.module, position: l.position, application: l.app,
      completed: this.completed.has(l.id), entitled: l.level <= this.maxLevel(l.programme),
      prerequisites: pre ? [{ id: pre.id, title: pre.title, completed: this.completed.has(pre.id) }] : [],
      exercises: id === EXERCISE.lesson ? [{ key: EXERCISE.key, title: EXERCISE.title }] : [],
    };
  }

  async completeLesson(id: string): Promise<Result<{ lesson_id: string; completed: true }>> {
    if (!this.profile.signedIn) return fail('not_signed_in', 'Sign in first.');
    const l = FIXTURE.find((x) => x.id === id);
    if (!l) return fail('not_found', 'Lesson is not in the published curriculum.');
    if (l.level > this.maxLevel(l.programme)) return fail('not_entitled', 'Your plan does not include this lesson.');
    if (l.requires && !this.completed.has(l.requires)) return fail('prerequisites_missing', 'Complete the prerequisite lessons first.', { missing: [l.requires] });
    if (!this.completed.has(id)) { this.completed.add(id); this.emit('lesson.completed', { lesson_id: id }); }
    return { ok: true, lesson_id: id, completed: true };
  }

  async featureDecisions(features: string[]) {
    return Object.fromEntries(features.map((f) => [f, this.authorize(f)]));
  }

  async startPractice(exercise: string, mode: PracticeMode): Promise<Result<Session>> {
    if (exercise !== EXERCISE.key) return fail('not_found', 'Unknown exercise.');
    const g = this.gate<Session>(EXERCISE.feature); if (g) return g;
    const id = uid();
    this.sessions.set(id, { id, mode, status: 'open' });
    this.emit('practice.started', { session_id: id, exercise, mode });
    return { ok: true, session_id: id, workspace_id: 'personal', exercise, title: EXERCISE.title, mode, instructions: EXERCISE.instructions };
  }

  private open(session: string) { return this.sessions.get(session); }

  async createContact(session: string, c: { first: string; last: string; email: string; stage: Stage; source?: string }): Promise<Result<{ contact: Contact }>> {
    const s = this.open(session);
    if (!s) return fail('session_forbidden', 'This practice session is not yours.');
    if (s.status !== 'open') return fail('session_closed', 'This practice session is closed. Start a new attempt.');
    const g = this.gate<{ contact: Contact }>('crm.contacts'); if (g) return g;
    const email = c.email.trim().toLowerCase();
    if (!EMAIL.test(email)) return fail('invalid_email', 'Use a fictional address on a reserved .example domain, for example name@company.example.', { field: 'email' });
    if (!c.first.trim() || !c.last.trim()) return fail('missing_name', 'Enter a first and last name.', { field: 'name' });
    if ([...this.contacts.values()].some((x) => x.email === email)) return fail('duplicate_email', 'A contact with this email already exists in your workspace.', { field: 'email' });
    const now = new Date().toISOString();
    const contact: Contact = { id: uid(), first_name: c.first.trim(), last_name: c.last.trim(), email, lifecycle_stage: c.stage, source: c.source?.trim() || null, notes: null, version: 1, created_at: now, updated_at: now, session_id: session };
    this.contacts.set(contact.id, contact);
    this.emit('contact.created', { contact_id: contact.id, session_id: session, lifecycle_stage: c.stage });
    return { ok: true, contact };
  }

  async updateContact(id: string, expectedVersion: number, patch: { stage?: Stage; notes?: string; first?: string; last?: string }): Promise<Result<{ contact: Contact }>> {
    const c = this.contacts.get(id);
    if (!c) return fail('not_found', 'Contact not found in your workspace.');
    const g = this.gate<{ contact: Contact }>('crm.contacts'); if (g) return g;
    if (c.version !== expectedVersion) return fail('version_conflict', 'This contact changed since you opened it. Reload and try again.', { current_version: c.version });
    if (patch.notes && patch.notes.length > 2000) return fail('notes_too_long', 'Notes can be at most 2,000 characters.', { field: 'notes' });
    const from = c.lifecycle_stage;
    const next: Contact = { ...c, lifecycle_stage: patch.stage ?? c.lifecycle_stage, notes: patch.notes ?? c.notes, first_name: patch.first?.trim() || c.first_name, last_name: patch.last?.trim() || c.last_name, version: c.version + 1, updated_at: new Date().toISOString() };
    this.contacts.set(id, next);
    this.emit('contact.updated', { contact_id: id, version: next.version, from_stage: from, to_stage: next.lifecycle_stage, session_id: c.session_id });
    return { ok: true, contact: next };
  }

  async listContacts(session?: string): Promise<Result<{ contacts: Contact[] }>> {
    const d = this.authorize('crm.contacts');
    const r = this.authorize('crm.read');
    if (!d.allowed && !r.allowed) return fail('locked', 'CRM is locked for you.');
    const all = [...this.contacts.values()].filter((c) => !session || c.session_id === session).sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { ok: true, contacts: all };
  }

  private validate(session: string) {
    const mine = [...this.contacts.values()].filter((c) => c.session_id === session);
    const valid = mine.filter((c) => /\.example$/i.test(c.email)).length;
    const changes = this.events.filter((e) => e.type === 'contact.updated' && e.payload.session_id === session && e.payload.from_stage !== e.payload.to_stage).length;
    const checks: Check[] = [
      { id: 'created', label: 'At least one contact created in this attempt', passed: mine.length >= 1, observed: mine.length },
      { id: 'synthetic_email', label: 'Every contact uses a reserved .example address', passed: mine.length >= 1 && valid === mine.length, observed: valid },
      { id: 'lifecycle_update', label: 'A contact record was updated to a new lifecycle stage', passed: changes >= 1, observed: changes },
    ];
    return { checks, passed: checks.every((c) => c.passed) };
  }

  async submitPractice(session: string): Promise<Result<Submission>> {
    const s = this.open(session);
    if (!s) return fail('session_forbidden', 'This practice session is not yours.');
    if (s.status !== 'open') return fail('session_closed', 'This attempt was already submitted.');
    const g = this.gate<Submission>(EXERCISE.feature); if (g) return g;
    const { checks, passed } = this.validate(session);
    let competency: Submission['competency'] = null;
    if (passed && s.mode !== 'free') {
      const newly = !this.competencies.has(EXERCISE.competency.key);
      if (newly) { this.competencies.set(EXERCISE.competency.key, new Date().toISOString()); this.emit('competency.achieved', { competency: EXERCISE.competency.key }); }
      competency = { ...EXERCISE.competency, provisional: true, newly_achieved: newly };
    }
    const result: Submission = { passed, checks, competency, mode: s.mode, note: s.mode === 'free' ? 'Free Practice attempts give feedback but never change grades or competencies.' : null, session_id: session };
    s.status = 'submitted'; s.result = result;
    this.emit('practice.submitted', { session_id: session, passed });
    return { ok: true, ...result };
  }

  async resetPractice(session: string): Promise<Result<{ removed_contacts: number }>> {
    const s = this.open(session);
    if (!s) return fail('session_forbidden', 'This practice session is not yours.');
    let n = 0;
    for (const [id, c] of this.contacts) if (c.session_id === session) { this.contacts.delete(id); n++; }
    if (s.status === 'open') s.status = 'reset';
    this.emit('practice.reset', { session_id: session, removed: n });
    return { ok: true, removed_contacts: n };
  }
}
