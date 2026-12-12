-- DEV ONLY (jovlis-dev). Never run on production.
-- 1. Test-fixture curriculum version for the Phase 1F demo: a copy of the imported CRM Level 1
--    structure, flagged is_test_fixture. The real imported curriculum stays in draft.
-- 2. Provisional competency + the CRM contact-types exercise.
-- 3. Deterministic synthetic companies and people (.example domains, SIM- phone ids).
-- 4. Synthetic dev users (no passwords; cannot sign in) and mock subscriptions via the billing adapter.

insert into lab_registry.curriculum_versions (label, source_version, bundle_sha256, state, is_test_fixture, notes)
select 'TEST FIXTURE: CRM Level 1 (dev only)', v.source_version, 'fixture:crm-l1:' || v.bundle_sha256, 'draft', true,
       'Copy of the imported CRM Level 1 structure so the 1F demo can run in dev. Not approved curriculum. Never publish outside dev.'
from lab_registry.curriculum_versions v where v.label like 'Curriculum % (imported draft)'
on conflict (bundle_sha256) do nothing;

with src as (select id from lab_registry.curriculum_versions where label like 'Curriculum % (imported draft)'),
     fx as (select id from lab_registry.curriculum_versions where bundle_sha256 like 'fixture:crm-l1:%')
insert into lab_registry.lessons (version_id, lesson_id, programme_code, level, module_no, position, title, application_key, unlock_condition, scenario_id, recommended_minutes, source_status, permission_review_required, content)
select fx.id, l.lesson_id, l.programme_code, l.level, l.module_no, l.position, l.title, l.application_key, l.unlock_condition, l.scenario_id, l.recommended_minutes, l.source_status, l.permission_review_required, l.content
from lab_registry.lessons l, src, fx where l.version_id = src.id and l.programme_code = 'CR' and l.level = 1
on conflict do nothing;

with src as (select id from lab_registry.curriculum_versions where label like 'Curriculum % (imported draft)'),
     fx as (select id from lab_registry.curriculum_versions where bundle_sha256 like 'fixture:crm-l1:%')
insert into lab_registry.lesson_prerequisites
select fx.id, p.lesson_id, p.requires_lesson_id from lab_registry.lesson_prerequisites p, src, fx
where p.version_id = src.id and exists (select 1 from lab_registry.lessons x where x.version_id = fx.id and x.lesson_id = p.lesson_id)
  and exists (select 1 from lab_registry.lessons x where x.version_id = fx.id and x.lesson_id = p.requires_lesson_id)
on conflict do nothing;

with src as (select id from lab_registry.curriculum_versions where label like 'Curriculum % (imported draft)'),
     fx as (select id from lab_registry.curriculum_versions where bundle_sha256 like 'fixture:crm-l1:%')
insert into lab_registry.lesson_permissions
select fx.id, p.lesson_id, p.feature_key from lab_registry.lesson_permissions p, src, fx
where p.version_id = src.id and exists (select 1 from lab_registry.lessons x where x.version_id = fx.id and x.lesson_id = p.lesson_id)
on conflict do nothing;

-- Publish the fixture in dev only (draft -> under_review -> approved -> published), recorded in the audit log.
update lab_registry.curriculum_versions set state = 'published', state_changed_at = now()
where bundle_sha256 like 'fixture:crm-l1:%' and state = 'draft'
  and not exists (select 1 from lab_registry.curriculum_versions where state = 'published');
insert into lab.audit_logs (actor_id, action, target, allowed, detail)
select null, 'curriculum.state', id::text, true, '{"from":"draft","to":"published","by":"dev_seed.sql","note":"dev test fixture only"}'::jsonb
from lab_registry.curriculum_versions where bundle_sha256 like 'fixture:crm-l1:%'
  and not exists (select 1 from lab.audit_logs where action = 'curriculum.state' and detail->>'by' = 'dev_seed.sql');

insert into lab_registry.competencies (key, name, programme_code, provisional, description) values
  ('cr.contact_types', 'Record and classify contacts by lifecycle stage', 'CR', true,
   'Provisional, derived from lesson crm-operations-m1-l4 and its crm.contacts permission. Awaiting academic review.')
on conflict (key) do nothing;

insert into lab_registry.exercises (key, lesson_id, application_key, feature_key, competency_key, title, instructions, validator, is_test_fixture) values
  ('crm.contact_types.v1', 'crm-operations-m1-l4', 'crm', 'crm.contacts', 'cr.contact_types',
   'Classify a new enquiry in the CRM',
   '{"brief":"A fictional company has sent an enquiry. Record the person in the practice CRM and classify them correctly.","steps":["Create a contact for the enquiry using a fictional .example email address.","Set the lifecycle stage you think fits on first contact.","After the discovery call, update the same contact to the stage that now applies.","Submit the exercise for feedback."],"safety":"Practice data only. Nothing is sent to anyone."}'::jsonb,
   'crm_contact_types_v1', true)
on conflict (key) do nothing;

-- Synthetic dataset v1 (deterministic, fictional).
insert into lab_registry.synthetic_companies (id, dataset_version, name, industry, country, employees, revenue_band, domain, challenge) values
  ('co-harbourline', 'synthetic-v1', 'Harbourline Logistics', 'Logistics', 'Nigeria', 140, '$5M-$10M', 'harbourline.example', 'Leads from the website go unanswered for days.'),
  ('co-brightdesk', 'synthetic-v1', 'Brightdesk Studio', 'Design agency', 'Ghana', 18, '$500K-$1M', 'brightdesk.example', 'No shared view of client projects and renewals.'),
  ('co-meridian', 'synthetic-v1', 'Meridian Health Supplies', 'Healthcare distribution', 'Kenya', 85, '$1M-$5M', 'meridianhealth.example', 'Duplicate customer records across three spreadsheets.'),
  ('co-kestrel', 'synthetic-v1', 'Kestrel Learning', 'Education', 'South Africa', 40, '$1M-$5M', 'kestrel.example', 'Trial users are not followed up after sign-up.'),
  ('co-northgate', 'synthetic-v1', 'Northgate Property Group', 'Real estate', 'United Kingdom', 220, '$10M-$50M', 'northgate.example', 'Agents keep viewing requests in personal inboxes.'),
  ('co-solace', 'synthetic-v1', 'Solace Foods', 'Food and beverage', 'Nigeria', 60, '$1M-$5M', 'solacefoods.example', 'Wholesale buyers churn without warning.')
on conflict (id) do nothing;

insert into lab_registry.synthetic_people (id, dataset_version, company_id, first_name, last_name, title, email, phone_sim)
select 'p-' || c.id || '-' || g, 'synthetic-v1', c.id,
       (array['Adaeze','Kwame','Wanjiru','Thabo','Eleanor','Tunde','Ama','Brian'])[1 + (g + length(c.id)) % 8],
       (array['Okafor','Mensah','Njoroge','Dlamini','Hughes','Bakare','Owusu','Otieno'])[1 + (g * 3 + length(c.id)) % 8],
       (array['Operations Manager','Founder','Head of Sales','Customer Success Lead'])[g],
       lower((array['adaeze','kwame','wanjiru','thabo','eleanor','tunde','ama','brian'])[1 + (g + length(c.id)) % 8]) || '.' || g || '@' || c.domain,
       'SIM-' || upper(substr(c.id, 4, 3)) || '-' || lpad(g::text, 3, '0')
from lab_registry.synthetic_companies c, generate_series(1, 4) g
on conflict (id) do nothing;

-- Synthetic dev users. No password: these accounts cannot sign in; tests act as them via JWT claims.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, '', now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('display_name', u.name, 'synthetic', true)
from (values
  ('11111111-1111-4111-8111-000000000001', 'crm.beginner@jovlis-dev.example', 'Synthetic CRM beginner'),
  ('11111111-1111-4111-8111-000000000002', 'no.subscription@jovlis-dev.example', 'Synthetic student without a plan'),
  ('11111111-1111-4111-8111-000000000003', 'va.starter@jovlis-dev.example', 'Synthetic VA starter'),
  ('11111111-1111-4111-8111-000000000004', 'mastery@jovlis-dev.example', 'Synthetic Mastery student'),
  ('11111111-1111-4111-8111-000000000005', 'admin@jovlis-dev.example', 'Synthetic admin')
) u(id, email, name)
on conflict (id) do nothing;

insert into lab.user_roles values
  ('11111111-1111-4111-8111-000000000001','student'), ('11111111-1111-4111-8111-000000000002','student'),
  ('11111111-1111-4111-8111-000000000003','student'), ('11111111-1111-4111-8111-000000000004','student'),
  ('11111111-1111-4111-8111-000000000005','admin')
on conflict do nothing;

select lab_private.apply_billing_event('mock', 'seed-sub-crm-beginner', 'subscription.created',
  '{"user_id":"11111111-1111-4111-8111-000000000001","subscription_ref":"mock-sub-1","plan":"starter","interval":"month","programmes":["CR"]}');
select lab_private.apply_billing_event('mock', 'seed-sub-va-starter', 'subscription.created',
  '{"user_id":"11111111-1111-4111-8111-000000000003","subscription_ref":"mock-sub-3","plan":"starter","interval":"month","programmes":["VA"]}');
select lab_private.apply_billing_event('mock', 'seed-sub-mastery', 'subscription.created',
  '{"user_id":"11111111-1111-4111-8111-000000000004","subscription_ref":"mock-sub-4","plan":"mastery","interval":"year","programmes":[]}');
