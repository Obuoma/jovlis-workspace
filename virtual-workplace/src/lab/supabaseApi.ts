/**
 * Supabase implementation of LabApi: calls the public.lab_* RPCs with the signed-in student's JWT.
 * Configure with VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (publishable key only;
 * never a service-role key). Authentication reuses the portal's existing Supabase Auth users.
 */
import type { Communities, Contact, Credential, Dashboard, Decision, IntegrationOverview, LabApi, Curriculum, LectureOpen, Lesson, LessonSummary, PracticeMode, Result, Session, SlideResult, Stage, Submission, PreviewMode, PreviewStatus } from './api';

export class SupabaseLabApi implements LabApi {
  readonly kind = 'supabase' as const;
  constructor(private url: string, private key: string, private accessToken: () => string | null) {}

  private async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const token = this.accessToken();
    let res: Response;
    try {
      res = await fetch(`${this.url}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: this.key, Authorization: `Bearer ${token ?? this.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
    } catch {
      return { ok: false, error: { reason: 'network', message: 'You appear to be offline. Your work is safe; try again when you are back online.' } } as T;
    }
    if (!res.ok) {
      const message = res.status === 401 ? 'Your session has expired. Sign in again.' : 'Something went wrong on our side. Try again.';
      return { ok: false, error: { reason: res.status === 401 ? 'not_signed_in' : 'server', message } } as T;
    }
    return (await res.json()) as T;
  }

  dashboard() { return this.rpc<Result<Dashboard>>('lab_dashboard'); }
  lesson(id: string) { return this.rpc<Result<Lesson>>('lab_lesson', { p_lesson_id: id }); }
  curriculum(programme: string) { return this.rpc<Result<Curriculum>>('lab_curriculum', { p_programme: programme }); }
  previewStatus() { return this.rpc<Result<PreviewStatus>>('lab_admin_preview_status'); }
  setPreview(mode: PreviewMode, plan: string | null = null, programmes: string[] = []) { return this.rpc<Result<PreviewStatus>>('lab_admin_set_preview', { p_mode: mode, p_plan: plan, p_programmes: programmes }); }
  myLessons() { return this.rpc<Result<{ lessons: LessonSummary[] }>>('lab_my_lessons'); }
  completeLesson(id: string) { return this.rpc<Result<{ lesson_id: string; completed: true }>>('lab_complete_lesson', { p_lesson_id: id }); }
  featureDecisions(features: string[]) { return this.rpc<Record<string, Decision>>('lab_feature_decisions', { p_features: features }); }
  startPractice(exercise: string, mode: PracticeMode) { return this.rpc<Result<Session>>('lab_start_practice', { p_exercise: exercise, p_mode: mode }); }
  createContact(session: string, c: { first: string; last: string; email: string; stage: Stage; source?: string; requestId?: string }) {
    return this.rpc<Result<{ contact: Contact }>>('lab_crm_create_contact', { p_session: session, p_first: c.first, p_last: c.last, p_email: c.email, p_stage: c.stage, p_source: c.source ?? null, p_request_id: c.requestId ?? null });
  }
  updateContact(id: string, expectedVersion: number, p: { stage?: Stage; notes?: string; first?: string; last?: string }) {
    return this.rpc<Result<{ contact: Contact }>>('lab_crm_update_contact', { p_contact: id, p_expected_version: expectedVersion, p_stage: p.stage ?? null, p_notes: p.notes ?? null, p_first: p.first ?? null, p_last: p.last ?? null });
  }
  listContacts(session?: string) { return this.rpc<Result<{ contacts: Contact[] }>>('lab_crm_list_contacts', { p_session: session ?? null }); }
  submitPractice(session: string) { return this.rpc<Result<Submission>>('lab_submit_practice', { p_session: session }); }
  resetPractice(session: string) { return this.rpc<Result<{ removed_contacts: number }>>('lab_reset_practice', { p_session: session }); }
  myCredentials() { return this.rpc<Result<{ credentials: Credential[] }>>('lab_my_credentials'); }
  myCommunities() { return this.rpc<Result<Communities>>('lab_my_communities'); }
  integrationOverview() { return this.rpc<Result<IntegrationOverview>>('lab_admin_integration_overview'); }

  openLecture(lessonId: string) { return this.rpc<Result<LectureOpen>>('lab_lecture_open', { p_lesson_id: lessonId }); }
  saveLectureState(documentId: string, lastPage: number, bookmarks: number[]) {
    return this.rpc<Result<Record<string, never>>>('lab_lecture_save_state', { p_document: documentId, p_last_page: lastPage, p_bookmarks: bookmarks });
  }
  addLectureNote(documentId: string, page: number, body: string) {
    return this.rpc<Result<{ id: string }>>('lab_lecture_add_note', { p_document: documentId, p_page: page, p_body: body });
  }

  /**
   * Fetches one watermarked slide from the lecture-slide edge function with the student's own token.
   * The image is kept in memory as an object URL; no storage address ever reaches the browser.
   */
  async lectureSlide(viewSession: string, slide: number, thumb = false): Promise<SlideResult> {
    const token = this.accessToken();
    if (!token) return { ok: false, error: { reason: 'not_signed_in', message: 'Sign in to view lectures.' } };
    const q = new URLSearchParams({ s: viewSession, n: String(slide) });
    if (thumb) q.set('thumb', '1');
    let res: Response;
    try {
      res = await fetch(`${this.url}/functions/v1/lecture-slide?${q}`, {
        headers: { apikey: this.key, Authorization: `Bearer ${token}` }, cache: 'no-store', credentials: 'omit',
      });
    } catch {
      return { ok: false, error: { reason: 'network', message: 'You appear to be offline. Try again when you are back online.' } };
    }
    if (!res.ok) {
      const reason = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'server';
      return { ok: false, error: { reason, message: slideMessage(reason) } };
    }
    return { ok: true, url: URL.createObjectURL(await res.blob()) };
  }
}

function slideMessage(reason: string): string {
  switch (reason) {
    case 'not_signed_in': return 'Your sign-in has expired. Sign in again.';
    case 'not_entitled': return 'Your plan no longer includes this lecture.';
    case 'not_published': return 'This lecture is no longer available.';
    case 'session_expired': case 'session_revoked': case 'invalid_session': return 'Your viewing session ended. Reopen the lecture to continue.';
    case 'rate_limited': return 'Slides are being requested too quickly. Wait a moment and try again.';
    case 'no_such_slide': return 'That slide does not exist.';
    default: return 'The slide could not be loaded. Try again.';
  }
}
