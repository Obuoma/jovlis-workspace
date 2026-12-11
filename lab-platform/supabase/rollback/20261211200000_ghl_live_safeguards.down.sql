-- Reverses 20261211200000_ghl_live_safeguards.sql on dev. Run only with approval.
-- Vault secrets are removed by name; nothing outside these objects is touched.
drop function if exists public.lab_admin_link_test_contact(uuid,text,text);
drop function if exists public.lab_integration_health();
drop function if exists public.lab_integration_apply_webhook(text,boolean,jsonb);
drop function if exists public.lab_integration_complete_outbox(bigint,text,integer,text);
drop function if exists public.lab_integration_claim_outbox(integer);
drop function if exists public.lab_integration_adapter_mode();
drop function if exists public.lab_integration_secret(text);
drop function if exists lab_private.contact_allowed(text);
drop function if exists lab_private.setting_json(text);
alter table lab.integration_webhook_events drop column if exists correlation_id, drop column if exists rejection_reason;
alter table lab.integration_event_outbox drop column if exists correlation_id, drop column if exists locked_until, drop column if exists last_http_status;
alter table lab.credential_issuance_events drop column if exists correlation_id, drop column if exists accepted_at,
  drop column if exists confirmed_at, drop column if exists confirm_webhook_id, drop column if exists outcome_unknown;
delete from lab_registry.credential_requirements where template_key = 'test.certificate.crm_contact_classification';
delete from lab_registry.credential_templates where key = 'test.certificate.crm_contact_classification'
  and not exists (select 1 from lab.student_credentials where template_key = 'test.certificate.crm_contact_classification');
update lab_registry.credential_templates set ghl_template_ref = null, ghl_trigger_tag = 'jovlis-issue-test-badge'
 where key = 'test.badge.crm_contact_classification';
delete from lab_private.settings where key in ('ghl_test_mode','ghl_contact_allowlist','ghl_allow_contact_upsert','ghl_confirm_window_minutes','ghl_webhook_max_skew_seconds');
delete from vault.secrets where name in ('GHL_WEBHOOK_SECRET','WORKER_INVOKE_SECRET');
