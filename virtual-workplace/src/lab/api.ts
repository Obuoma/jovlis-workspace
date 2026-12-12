/**
 * Client contract for the Simulation Lab RPCs (public.lab_* in Postgres).
 * Every call returns either { ok: true, ... } or { ok: false, error: { reason, message, ... } }.
 * The browser never decides access: it renders what the server returns.
 */
export type DenyReason =
  | 'not_signed_in' | 'unknown_feature' | 'no_published_curriculum' | 'subscription_inactive' | 'feature_not_mapped'
  | 'not_enrolled' | 'level_too_low' | 'lesson_incomplete' | 'competency_missing' | 'workspace_forbidden'
  | 'not_found' | 'not_entitled' | 'prerequisites_missing' | 'invalid_mode' | 'session_forbidden' | 'session_closed'
  | 'storage_limit' | 'invalid_email' | 'missing_name' | 'invalid_stage' | 'duplicate_email' | 'version_conflict'
  | 'notes_too_long' | 'locked' | 'network' | string;

export interface LabError {
  reason: DenyReason;
  message: string;
  field?: string;
  required_lesson?: { id: string; title: string; level: number; module: number; position: number };
  required_level?: number;
  upgrade_plan?: string;
  missing?: string[];
  current_version?: number;
}
export type Result<T> = ({ ok: true } & T) | { ok: false; error: LabError };

export type Decision = { allowed: true; unlocked_by?: string } | ({ allowed: false } & LabError);

export type Stage = 'lead' | 'prospect' | 'customer' | 'former_customer';
export const STAGES: { value: Stage; label: string }[] = [
  { value: 'lead', label: 'Lead' },
  { value: 'prospect', label: 'Prospect' },
  { value: 'customer', label: 'Customer' },
  { value: 'former_customer', label: 'Former customer' },
];

export interface Contact {
  id: string; first_name: string; last_name: string; email: string; lifecycle_stage: Stage;
  source: string | null; notes: string | null; version: number; created_at: string; updated_at: string; session_id: string | null;
}
export type PracticeMode = 'guided' | 'free' | 'workplace' | 'assessment';
export interface Check { id: string; label: string; passed: boolean; observed: number }

export interface Dashboard {
  student_name?: string | null;
  curriculum: { id: string; label: string; state: string; is_test_fixture: boolean } | null;
  entitlements: { programme: string; name: string; max_level: number; level_name: string; source: string }[];
  subscription: { plan: string; plan_name: string; status: string; interval: string; period_end: string } | null;
  progress: { programme: string; level: number; completed: number; total: number }[];
  completed_lessons: string[];
  competencies: { key: string; name: string; provisional: boolean; achieved_at: string }[];
  practice: { total: number; submitted: number; passed: number };
  recent_activity: { type: string; at: string; payload: Record<string, unknown> }[];
  exercises: { key: string; title: string; lesson_id: string; app: string; decision: Decision }[];
}
export interface Lesson {
  lesson_id: string; title: string; programme: string; level: number; module: number; position: number; application: string;
  completed: boolean; entitled: boolean;
  prerequisites: { id: string; title: string; completed: boolean }[];
  exercises: { key: string; title: string }[];
}
/** One row of the student's Lecture Materials list (Learning area). No file locations. */
export interface LessonSummary {
  lesson_id: string; title: string; programme: string; level: number; module: number; position: number;
  completed: boolean; entitled: boolean; lecture_published: boolean; has_practice: boolean;
}
export type LessonState = 'completed' | 'available' | 'locked';
export interface CurriculumLesson {
  lesson_id: string; title: string; level: number; module: number; position: number; minutes: number | null;
  application: string | null; state: LessonState; lock_reason: string | null; prerequisites: { id: string; title: string }[];
  has_practice: boolean; lecture_published: boolean;
}
export interface CurriculumModule { module: number; title: string | null; lessons: CurriculumLesson[] }
export interface CurriculumLevel { level: number; name: string; hours: number | null; project: string | null; unlocked: boolean; modules: CurriculumModule[] }
/** Programme → Level → Module → Lesson for one programme, with the student's own state on every lesson. */
export interface Curriculum { programme: string; enrolled: boolean; max_level: number; levels: CurriculumLevel[]; placeholder_titles: boolean }
export interface Session { session_id: string; workspace_id: string; exercise: string; title: string; mode: PracticeMode; instructions: { brief: string; steps: string[]; safety: string } }
export interface Submission { passed: boolean; checks: Check[]; competency: { key: string; name: string; provisional: boolean; newly_achieved: boolean } | null; mode: PracticeMode; note: string | null; session_id: string }

/** Credential states (lab.student_credentials.status). "issued" is set only after GoHighLevel confirms. */
export type CredentialStatus = 'not_eligible' | 'in_progress' | 'eligible' | 'pending_issuance' | 'issued' | 'failed' | 'revoked';
export type CredentialKind = 'certificate' | 'academic_badge' | 'practical_badge' | 'community_badge';
export interface Credential {
  id: string; key: string; kind: CredentialKind; title: string; programme: string | null; level: number | null;
  status: CredentialStatus; requirements_met: number; requirements_total: number; issued_at: string | null;
  credential_url: string | null; verification: string; test_fixture: boolean;
}
export type MembershipStatus = 'not_member' | 'pending_grant' | 'active' | 'pending_revoke' | 'revoked' | 'failed';
export interface CommunityGroup { key: string; name: string; programme: string | null; status: MembershipStatus }
export interface Communities { portal_url: string | null; groups: CommunityGroup[] }
export interface IntegrationOverview {
  adapter: string;
  outbox: Record<string, number>;
  dead_letters: { id: number; topic: string; error: string | null; attempts: number }[];
  credentials: Record<string, number>;
  verification_queue: number;
  contact_mappings: { total: number; synced: number };
  webhooks: Record<string, number>;
}

/** Personalised watermark text; burned into every slide image on the server. */
export interface LectureWatermark { copyright: string; licensed_to: string; student_id: string; notice: string }
/**
 * What lab_lecture_open returns. There is deliberately no file URL, bucket or path here: slides are
 * fetched one at a time with lectureSlide(view_session, n), which the server checks on every request.
 */
export interface LectureOpen {
  document_id: string; version: number; view_session: string; session_expires_at: string;
  slide_count: number; download_allowed: false; watermark: LectureWatermark;
  last_page: number; bookmarks: number[]; notes: { id: string; page: number; body: string }[];
  exercises: { key: string; title: string }[];
}
/** One slide as an in-memory image (object URL). Revoke it with URL.revokeObjectURL when no longer shown. */
export type SlideResult = { ok: true; url: string } | { ok: false; error: LabError };

/** Administrator preview state (lab_admin_preview_status). Students always get is_admin false. */
export type PreviewMode = 'admin' | 'student' | 'off';
export interface PreviewStatus { is_admin: boolean; preview: { mode: 'admin' | 'student'; plan: string | null; programmes: string[]; expires_at: string } | null }

export interface LabApi {
  readonly kind: 'mock' | 'supabase';
  dashboard(): Promise<Result<Dashboard>>;
  lesson(id: string): Promise<Result<Lesson>>;
  myLessons(): Promise<Result<{ lessons: LessonSummary[] }>>;
  curriculum(programme: string): Promise<Result<Curriculum>>;
  previewStatus(): Promise<Result<PreviewStatus>>;
  setPreview(mode: PreviewMode, plan?: string | null, programmes?: string[]): Promise<Result<PreviewStatus>>;
  completeLesson(id: string): Promise<Result<{ lesson_id: string; completed: true }>>;
  featureDecisions(features: string[]): Promise<Record<string, Decision>>;
  startPractice(exercise: string, mode: PracticeMode): Promise<Result<Session>>;
  createContact(session: string, c: { first: string; last: string; email: string; stage: Stage; source?: string; requestId?: string }): Promise<Result<{ contact: Contact }>>;
  updateContact(id: string, expectedVersion: number, patch: { stage?: Stage; notes?: string; first?: string; last?: string }): Promise<Result<{ contact: Contact }>>;
  listContacts(session?: string): Promise<Result<{ contacts: Contact[] }>>;
  submitPractice(session: string): Promise<Result<Submission>>;
  resetPractice(session: string): Promise<Result<{ removed_contacts: number }>>;
  myCredentials(): Promise<Result<{ credentials: Credential[] }>>;
  myCommunities(): Promise<Result<Communities>>;
  integrationOverview(): Promise<Result<IntegrationOverview>>;
  openLecture(lessonId: string): Promise<Result<LectureOpen>>;
  lectureSlide(viewSession: string, slide: number, thumb?: boolean): Promise<SlideResult>;
  saveLectureState(documentId: string, lastPage: number, bookmarks: number[]): Promise<Result<Record<string, never>>>;
  addLectureNote(documentId: string, page: number, body: string): Promise<Result<{ id: string }>>;
}

/** Human copy for lock and error reasons (server messages are shown as-is when present). */
export function reasonTitle(reason: DenyReason): string {
  switch (reason) {
    case 'subscription_inactive': return 'Subscription inactive';
    case 'not_enrolled': return 'Not in your programme';
    case 'level_too_low': return 'Opens at a higher level';
    case 'lesson_incomplete': return 'Complete a lesson first';
    case 'competency_missing': return 'Competency needed';
    case 'feature_not_mapped': return 'Not available yet';
    case 'no_published_curriculum': return 'Curriculum not published';
    case 'not_signed_in': return 'Sign in needed';
    case 'forbidden': return 'Not available to your account';
    case 'no_lecture': return 'Lecture not published yet';
    case 'not_entitled': return 'Not included in your plan';
    case 'session_expired': case 'session_revoked': case 'invalid_session': return 'Viewing session ended';
    case 'rate_limited': return 'Slow down';
    default: return 'Locked';
  }
}
