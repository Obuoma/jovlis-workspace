-- Rollback for 20261211170000_integration_foundation.sql (DEV ONLY; never run against production).
-- Removes everything the integration foundation added. Phase 1 tables, rows and functions are untouched.
-- WARNING: this removes credential, community, review and lecture records held in the new tables.
-- Export them first if they matter. Storage buckets are removed only when empty.

-- functions (explicit list: only what the migration created)
drop function if exists public.lab_admin_set_lecture_status(uuid, text);
drop function if exists public.lab_admin_register_lecture(text, text, text, text, int);
drop function if exists public.lab_lecture_add_note(uuid, int, text);
drop function if exists public.lab_lecture_save_state(uuid, int, int[]);
drop function if exists lab_private.can_read_document(uuid, uuid);
drop function if exists public.lab_lecture_open(text);
drop function if exists public.lab_my_communities();
drop function if exists public.lab_my_credentials();
drop function if exists public.lab_admin_revoke_credential(uuid, text);
drop function if exists public.lab_admin_verify_credential(uuid, text, text);
drop function if exists public.lab_admin_integration_overview();
drop function if exists lab_private.reconcile_credentials(interval);
drop function if exists lab_private.mock_ghl_dispatch(int);
drop function if exists lab_private.apply_ghl_webhook(text, text, text, jsonb, boolean);
drop function if exists lab_private.reconcile_community(uuid);
drop function if exists lab_private.evaluate_credentials(uuid);
drop function if exists lab_private.requirement_met(uuid, text, jsonb, lab.student_credentials);
drop function if exists lab_private.ensure_student_identity(uuid);
drop function if exists lab_private.enqueue(text, uuid, text, jsonb, text);
drop function if exists public.lab_review_lesson(uuid, text, text, text);
drop function if exists lab_private.set_review(uuid, text, text, uuid, boolean, text, jsonb);
drop function if exists lab_private.is_staff(uuid, text[]);

-- tables (children first)
drop table if exists lab.lecture_access_log;
drop table if exists lab.lecture_notes;
drop table if exists lab.lecture_reading_state;
drop table if exists lab_registry.lecture_documents;
drop table if exists lab.integration_webhook_events;
drop table if exists lab.integration_event_outbox;
drop table if exists lab.community_memberships;
drop table if exists lab_registry.community_groups;
drop table if exists lab.credential_sync_logs;
drop table if exists lab.credential_issuance_events;
drop table if exists lab.student_credentials;
drop table if exists lab.ghl_contact_mappings;
drop table if exists lab_registry.credential_requirements;
drop function if exists lab_private.check_requirement_kind();
drop table if exists lab_registry.credential_templates;
drop table if exists lab.lesson_reviews;

-- lesson identity columns (legacy lesson_id was never changed, so progress and permissions are unaffected)
alter table lab_registry.lessons
  drop column if exists review_status,
  drop column if exists sort_order,
  drop column if exists display_code,
  drop column if exists lesson_uuid;
drop table if exists lab_registry.lesson_identities;

-- settings added by the migration and the dev integration seed
delete from lab_private.settings where key in
  ('ghl_adapter','ghl_mock_auto_confirm','outbox_max_attempts','lecture_url_ttl_seconds','ghl_community_portal_url');

-- roles: the new roles must be removed from users before the old constraint can return
delete from lab.user_roles where role in ('academic_reviewer','integration_admin');
alter table lab.user_roles drop constraint user_roles_role_check;
alter table lab.user_roles add constraint user_roles_role_check check (role in ('student','instructor','admin'));

-- private lecture buckets (only if empty; Supabase refuses to remove a bucket that still holds objects)
delete from storage.buckets b where b.id in ('lecture-pdfs','lecture-sources')
  and not exists (select 1 from storage.objects o where o.bucket_id = b.id);
