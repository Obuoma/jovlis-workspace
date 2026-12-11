/**
 * Supabase implementation of LabApi: calls the public.lab_* RPCs with the signed-in student's JWT.
 * Configure with VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (publishable key only;
 * never a service-role key). Authentication reuses the portal's existing Supabase Auth users.
 */
import type { Communities, Contact, Credential, Dashboard, Decision, IntegrationOverview, LabApi, Lesson, PracticeMode, Result, Session, Stage, Submission } from './api';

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
}
