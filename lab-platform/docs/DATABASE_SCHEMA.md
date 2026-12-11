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
