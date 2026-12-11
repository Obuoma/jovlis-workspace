-- DEV ONLY. Never run in production.
-- A clearly labelled test badge so Demonstration A can run end to end against the mock GHL adapter.
insert into lab_registry.credential_templates (key, kind, title, programme_code, ghl_trigger_tag, active, is_test_fixture, notes) values
  ('test.badge.crm_contact_classification', 'practical_badge', 'TEST FIXTURE: CRM contact classification', 'CR',
   'jovlis-issue-test-badge', true, true, 'Dev fixture for Demonstration A. Not an approved credential.')
on conflict (key) do nothing;
insert into lab_registry.credential_requirements (template_key, requirement, params)
select 'test.badge.crm_contact_classification', 'competency', '{"key":"cr.contact_types"}'::jsonb
where not exists (select 1 from lab_registry.credential_requirements where template_key = 'test.badge.crm_contact_classification');

-- Link target for the dashboard's community button (the existing GHL Student Hub). No magic link is stored.
insert into lab_private.settings values ('ghl_community_portal_url', '"https://j8dmfp0otcjvh425xvpo.app.clientclub.net/dashboard"'::jsonb)
on conflict (key) do nothing;
