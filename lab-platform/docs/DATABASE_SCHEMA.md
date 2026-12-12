# Database schema (dev)

Migrations: `supabase/migrations/20261211150000_lab_foundation.sql`, `20261211150100_lab_functions.sql`. Rollbacks: `supabase/rollback/*.down.sql` (run functions first). These have been applied to `jovlis-dev` only.

## lab_registry (reference data, versioned by curriculum version)
programmes, levels, plans (5 official USD plans plus 5 inactive legacy rows), curriculum_versions (state, bundle_sha256, is_test_fixture), learning_models (hours per level/module), applications (39), lessons, lesson_prerequisites, features (526), lesson_permissions (lesson → feature), bridge_workshops, competencies, exercises, legacy_curriculum_map, synthetic_companies, synthetic_people.

## lab (per-student data)
user_roles, subscriptions, subscription_programmes, billing_events (append-only, idempotency key), legacy_entitlements, lesson_progress, student_competencies (provisional flag), workspaces, workspace_members, practice_sessions (mode, status, result), workplace_tasks, crm_contacts (version for optimistic locking, `.example` email check), domain_events, audit_logs, user_preferences, assessment_attempts, survey_responses, ai_usage.

## lab_private
settings (grace days, storage limits), plus the helper functions: authorize, gate, fail, entitlements, open_session, validators, apply_billing_event.

## Public RPCs (authenticated role only)
lab_dashboard, lab_lesson, lab_complete_lesson, lab_feature_decisions, lab_start_practice, lab_crm_create_contact, lab_crm_update_contact, lab_crm_list_contacts, lab_submit_practice, lab_reset_practice, lab_get_preferences, lab_set_preferences, lab_admin_set_curriculum_state (checks the admin role).

## Rules enforced in the database
- Student rows always carry `user_id`. Every RPC filters by `auth.uid()`, and the suite proves cross-student access fails.
- Progress, billing history and audit rows are never deleted. Expiry removes access and keeps progress.
- No lesson is completed except by `lab_complete_lesson`, which the student calls.

## Integration foundation (`20261211170000_integration_foundation.sql`, dev only)

Rollback: `rollback/20261211170000_integration_foundation.down.sql`. Additive: no existing column, row or table removed.

- **Roles:** adds `academic_reviewer` and `integration_admin`.
- **Lesson identity:** `lab_registry.lesson_identities` (625); `lessons` gains `lesson_uuid`, `display_code`, `sort_order`, `review_status` (9 states). `lab.lesson_reviews` append-only history.
- **Credentials:** `lab_registry.credential_templates` (45), `credential_requirements`; `lab.student_credentials`, `credential_issuance_events`, `credential_sync_logs`.
- **GHL identity:** `lab.ghl_contact_mappings`.
- **Community:** `lab_registry.community_groups` (10), `lab.community_memberships`.
- **Integration:** `lab.integration_event_outbox`, `lab.integration_webhook_events`.
- **Lectures:** `lab_registry.lecture_documents`, `lab.lecture_reading_state`, `lab.lecture_notes`, `lab.lecture_access_log`; private buckets `lecture-pdfs`, `lecture-sources`.
- **New RPCs:** lab_review_lesson, lab_my_credentials, lab_my_communities, lab_lecture_open, lab_lecture_save_state, lab_lecture_add_note, lab_admin_integration_overview, lab_admin_verify_credential, lab_admin_revoke_credential, lab_admin_register_lecture, lab_admin_set_lecture_status.
- RLS enabled on every new table with no policies (tested).
