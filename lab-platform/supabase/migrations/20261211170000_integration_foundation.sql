-- JOVLIS: integration foundation (dev). Additive only: no existing column, row or table is removed.
-- Adds: permanent lesson identity and display codes, academic review workflow, credential and badge
-- registry with eligibility engine, GoHighLevel identity mapping, community groups, transactional
-- outbox and webhook inbox, and private lecture publishing.
-- Rollback: rollback/20261211170000_integration_foundation.down.sql

-- ---------------------------------------------------------------- roles
alter table lab.user_roles drop constraint user_roles_role_check;
alter table lab.user_roles add constraint user_roles_role_check
  check (role in ('student','instructor','admin','academic_reviewer','integration_admin'));

-- ---------------------------------------------------------------- permanent lesson identity
-- lesson_uuid never changes. legacy_lesson_id stays the key for progress, permissions and URLs.
-- display_code / sort_order are presentation only and may be corrected without touching identity.
create table lab_registry.lesson_identities (
  lesson_uuid uuid primary key,
  legacy_lesson_id text not null unique,
  programme_code text not null references lab_registry.programmes(code),
  created_at timestamptz not null default now()
);

alter table lab_registry.lessons
  add column lesson_uuid uuid references lab_registry.lesson_identities(lesson_uuid),
  add column display_code text,
  add column sort_order int,
  add column review_status text not null default 'draft'
    check (review_status in ('draft','under_review','minor_revision_required','major_revision_required',
                             'technical_verification_required','ready_for_approval','approved','published','archived'));

insert into lab_registry.lesson_identities (lesson_uuid, legacy_lesson_id, programme_code)
select distinct on (lesson_id)
  extensions.uuid_generate_v5('6f1d1c3e-8b1a-4c55-9b77-0a6a3f0c2b10'::uuid, lesson_id), lesson_id, programme_code
from lab_registry.lessons order by lesson_id
on conflict (legacy_lesson_id) do nothing;

update lab_registry.lessons l set
  lesson_uuid = i.lesson_uuid,
  display_code = l.programme_code || '-M' || lpad(l.module_no::text, 2, '0') || '-L' || l.position,
  sort_order = (l.module_no - 1) * 5 + l.position
from lab_registry.lesson_identities i where i.legacy_lesson_id = l.lesson_id;

-- Append-only review history. lessons.review_status is the current state.
create table lab.lesson_reviews (
  id bigint generated always as identity primary key,
  version_id uuid not null,
  lesson_id text not null,
  from_status text,
  to_status text not null,
  reviewer_id uuid,
  automated boolean not null default false,
  notes text check (length(notes) <= 4000),
  issues jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (version_id, lesson_id) references lab_registry.lessons(version_id, lesson_id) on delete cascade,
  check (not (automated and to_status in ('approved','published','archived')))
);

-- ---------------------------------------------------------------- credentials
create table lab_registry.credential_templates (
  key text primary key,
  kind text not null check (kind in ('certificate','academic_badge','practical_badge','community_badge')),
  title text not null,
  programme_code text references lab_registry.programmes(code),
  level int references lab_registry.levels(level),
  issuer text not null default 'ghl_workflow' check (issuer in ('ghl_workflow','ghl_native')),
  ghl_template_ref text,          -- name/id of the GHL certificate or badge, once mapped
  ghl_trigger_tag text,           -- tag the integration service adds to start the GHL issue workflow
  active boolean not null default false,
  is_test_fixture boolean not null default false,
  notes text
);

create table lab_registry.credential_requirements (
  id bigint generated always as identity primary key,
  template_key text not null references lab_registry.credential_templates(key) on delete cascade,
  requirement text not null check (requirement in ('lessons_completed','level_completed_any','competency','assessment_passed','instructor_approval','ghl_native')),
  params jsonb not null default '{}'::jsonb
);

-- Academic and practical credentials can never depend on community activity or on payment alone.
create or replace function lab_private.check_requirement_kind() returns trigger
language plpgsql set search_path = '' as $$
declare v_kind text;
begin
  select kind into v_kind from lab_registry.credential_templates where key = new.template_key;
  if v_kind = 'community_badge' and new.requirement <> 'ghl_native' then
    raise exception 'community badges are issued natively in GoHighLevel';
  end if;
  if v_kind <> 'community_badge' and new.requirement = 'ghl_native' then
    raise exception 'academic and practical credentials need academic requirements';
  end if;
  return new;
end $$;
create trigger credential_requirement_kind before insert or update on lab_registry.credential_requirements
for each row execute function lab_private.check_requirement_kind();

create table lab.ghl_contact_mappings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  jovlis_student_id text not null unique,
  ghl_contact_id text unique,
  match_method text check (match_method in ('created','matched_verified_email','admin_linked','mock')),
  sync_status text not null default 'pending' check (sync_status in ('pending','synced','conflict','failed')),
  verified_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);

create table lab.student_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  template_key text not null references lab_registry.credential_templates(key),
  credential_type text not null,
  programme_code text references lab_registry.programmes(code),
  level int,
  competency_key text,
  curriculum_version_id uuid,
  status text not null default 'not_eligible'
    check (status in ('not_eligible','in_progress','eligible','pending_issuance','issued','failed','revoked')),
  requirements_met int not null default 0,
  requirements_total int not null default 0,
  ghl_template_ref text,
  external_ref text,
  credential_url text,
  eligibility_at timestamptz,
  issued_at timestamptz,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','confirmed_by_webhook','admin_verified','reconciliation_pending')),
  sync_status text not null default 'none' check (sync_status in ('none','queued','accepted','confirmed','failed')),
  instructor_approved_by uuid,
  revoked_at timestamptz,
  revoked_reason text,
  updated_at timestamptz not null default now(),
  unique (user_id, template_key)
);

create table lab.credential_issuance_events (
  id uuid primary key default gen_random_uuid(),
  credential_id uuid not null references lab.student_credentials(id) on delete cascade,
  action text not null check (action in ('issue','revoke')),
  idempotency_key text not null unique,
  status text not null default 'queued' check (status in ('queued','accepted','confirmed','failed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table lab.credential_sync_logs (
  id bigint generated always as identity primary key,
  credential_id uuid references lab.student_credentials(id) on delete cascade,
  event text not null,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------- community
create table lab_registry.community_groups (
  key text primary key,
  name text not null,
  programme_code text references lab_registry.programmes(code),
  rule text not null check (rule in ('active_student','programme','graduate','admin_only')),
  keep_for_alumni boolean not null default false,
  ghl_group_ref text,
  active boolean not null default true
);

create table lab.community_memberships (
  user_id uuid not null references auth.users(id) on delete cascade,
  group_key text not null references lab_registry.community_groups(key),
  status text not null check (status in ('pending_grant','active','pending_revoke','revoked')),
  reason text,
  updated_at timestamptz not null default now(),
  primary key (user_id, group_key)
);

-- ---------------------------------------------------------------- outbox / inbox
create table lab.integration_event_outbox (
  id bigint generated always as identity primary key,
  topic text not null check (topic in ('ghl.contact.upsert','ghl.credential.issue','ghl.credential.revoke','ghl.community.grant','ghl.community.revoke')),
  user_id uuid references auth.users(id) on delete cascade,
  aggregate_id text,
  payload jsonb not null,
  idempotency_key text not null unique,
  status text not null default 'pending' check (status in ('pending','sent','failed','dead','cancelled')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on lab.integration_event_outbox (status, next_attempt_at);

create table lab.integration_webhook_events (
  id bigint generated always as identity primary key,
  source text not null check (source in ('ghl','payment','mock_ghl')),
  external_event_id text not null,
  event_type text not null,
  signature_valid boolean not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  result text,
  unique (source, external_event_id)
);

-- ---------------------------------------------------------------- lecture publishing
create table lab_registry.lecture_documents (
  id uuid primary key default gen_random_uuid(),
  legacy_lesson_id text not null,
  lesson_uuid uuid references lab_registry.lesson_identities(lesson_uuid),
  kind text not null check (kind in ('pptx','pdf')),
  version int not null default 1,
  storage_bucket text not null check (storage_bucket in ('lecture-sources','lecture-pdfs')),
  storage_path text not null,
  sha256 text,
  page_count int,
  review_status text not null default 'draft' check (review_status in ('draft','under_review','approved','published','archived')),
  approved_by uuid,
  approved_at timestamptz,
  published_at timestamptz,
  is_test_fixture boolean not null default false,
  created_at timestamptz not null default now(),
  unique (legacy_lesson_id, kind, version),
  check ((kind = 'pptx' and storage_bucket = 'lecture-sources') or (kind = 'pdf' and storage_bucket = 'lecture-pdfs'))
);

create table lab.lecture_reading_state (
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references lab_registry.lecture_documents(id) on delete cascade,
  last_page int not null default 1 check (last_page >= 1),
  bookmarks int[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (user_id, document_id),
  check (cardinality(bookmarks) <= 200)
);

create table lab.lecture_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references lab_registry.lecture_documents(id) on delete cascade,
  page int not null check (page >= 1),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table lab.lecture_access_log (
  id bigint generated always as identity primary key,
  user_id uuid,
  document_id uuid,
  legacy_lesson_id text,
  granted boolean not null,
  reason text,
  at timestamptz not null default now()
);

-- Private buckets: no storage policies, so only server code with the service role can read.
-- Students get short-lived signed URLs from the lecture-url edge function after lab_lecture_open allows it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('lecture-pdfs', 'lecture-pdfs', false, 52428800, array['application/pdf']),
  ('lecture-sources', 'lecture-sources', false, 104857600, array['application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------- RLS (deny by default)
alter table lab_registry.lesson_identities enable row level security;
alter table lab.lesson_reviews enable row level security;
alter table lab_registry.credential_templates enable row level security;
alter table lab_registry.credential_requirements enable row level security;
alter table lab.ghl_contact_mappings enable row level security;
alter table lab.student_credentials enable row level security;
alter table lab.credential_issuance_events enable row level security;
alter table lab.credential_sync_logs enable row level security;
alter table lab_registry.community_groups enable row level security;
alter table lab.community_memberships enable row level security;
alter table lab.integration_event_outbox enable row level security;
alter table lab.integration_webhook_events enable row level security;
alter table lab_registry.lecture_documents enable row level security;
alter table lab.lecture_reading_state enable row level security;
alter table lab.lecture_notes enable row level security;
alter table lab.lecture_access_log enable row level security;

-- ---------------------------------------------------------------- registry seed
insert into lab_private.settings values
  ('ghl_adapter', '"mock"'::jsonb),            -- 'mock' until a GHL token is approved; real calls happen only in the edge worker
  ('ghl_mock_auto_confirm', '1'::jsonb),        -- dev: the mock adapter also emits the confirmation webhook
  ('outbox_max_attempts', '5'::jsonb),
  ('lecture_url_ttl_seconds', '300'::jsonb)
on conflict (key) do nothing;

insert into lab_registry.community_groups (key, name, programme_code, rule, keep_for_alumni) values
  ('student-community', 'JOVLIS Student Community', null, 'active_student', true),
  ('hub-va', 'Virtual Assistance Hub', 'VA', 'programme', false),
  ('hub-sa', 'Sales & Lead Generation Hub', 'SA', 'programme', false),
  ('hub-dm', 'Digital Marketing Hub', 'DM', 'programme', false),
  ('hub-cr', 'CRM & Customer Success Hub', 'CR', 'programme', false),
  ('hub-ai', 'Business Automation & AI Hub', 'AI', 'programme', false),
  ('careers', 'Career & Job Opportunities', null, 'active_student', true),
  ('freelancing', 'Freelancing & Business Opportunities', null, 'active_student', true),
  ('alumni', 'Alumni Network', null, 'graduate', true),
  ('announcements', 'Announcements & Events', null, 'active_student', true);

-- Certificates: one per programme and level. Eligibility = every core lesson of the level completed
-- AND a passed post-level assessment. Inactive until the GHL template is mapped and approved.
insert into lab_registry.credential_templates (key, kind, title, programme_code, level, ghl_trigger_tag, active)
select 'cert.' || lower(p.code) || '.l' || lv.level, 'certificate', p.name || ': Level ' || lv.level || ' ' || lv.name, p.code, lv.level,
       'jovlis-issue-cert-' || lower(p.code) || '-l' || lv.level, false
from lab_registry.programmes p cross join lab_registry.levels lv;
insert into lab_registry.credential_requirements (template_key, requirement, params)
select key, 'lessons_completed', jsonb_build_object('programme', programme_code, 'level', level) from lab_registry.credential_templates where kind = 'certificate';
insert into lab_registry.credential_requirements (template_key, requirement, params)
select key, 'assessment_passed', jsonb_build_object('kind', 'post_level', 'programme', programme_code, 'level', level, 'min_percent', 70)
from lab_registry.credential_templates where kind = 'certificate';

insert into lab_registry.credential_templates (key, kind, title, level, ghl_trigger_tag, active)
select 'badge.academic.l' || level, 'academic_badge', 'Level ' || level || ': ' || name, level, 'jovlis-issue-badge-academic-l' || level, false
from lab_registry.levels;
insert into lab_registry.credential_requirements (template_key, requirement, params)
select key, 'level_completed_any', jsonb_build_object('level', level) from lab_registry.credential_templates where kind = 'academic_badge';

-- Practical badges: inactive until their competencies and assessments are approved.
insert into lab_registry.credential_templates (key, kind, title, programme_code, ghl_trigger_tag, active, notes) values
  ('badge.practical.crm_administrator', 'practical_badge', 'CRM Administrator', 'CR', 'jovlis-issue-badge-crm-administrator', false, 'awaiting competency mapping'),
  ('badge.practical.lead_generation', 'practical_badge', 'Lead Generation Specialist', 'SA', 'jovlis-issue-badge-lead-generation', false, 'awaiting competency mapping'),
  ('badge.practical.executive_va', 'practical_badge', 'Executive Virtual Assistant', 'VA', 'jovlis-issue-badge-executive-va', false, 'awaiting competency mapping'),
  ('badge.practical.workflow_automation', 'practical_badge', 'Workflow Automation Builder', 'AI', 'jovlis-issue-badge-workflow-automation', false, 'awaiting competency mapping'),
  ('badge.practical.ai_agent_builder', 'practical_badge', 'AI Agent Builder', 'AI', 'jovlis-issue-badge-ai-agent-builder', false, 'awaiting competency mapping'),
  ('badge.practical.email_outreach', 'practical_badge', 'Email Outreach Specialist', 'SA', 'jovlis-issue-badge-email-outreach', false, 'awaiting competency mapping'),
  ('badge.practical.website_funnel', 'practical_badge', 'Website & Funnel Builder', 'DM', 'jovlis-issue-badge-website-funnel', false, 'awaiting competency mapping'),
  ('badge.practical.digital_advertising', 'practical_badge', 'Digital Advertising Specialist', 'DM', 'jovlis-issue-badge-digital-advertising', false, 'awaiting competency mapping'),
  ('badge.practical.customer_success', 'practical_badge', 'Customer Success Specialist', 'CR', 'jovlis-issue-badge-customer-success', false, 'awaiting competency mapping'),
  ('badge.practical.data_management', 'practical_badge', 'Data Management Specialist', null, 'jovlis-issue-badge-data-management', false, 'awaiting competency mapping');

-- Community badges are awarded natively in GHL; Supabase only mirrors them from webhooks.
insert into lab_registry.credential_templates (key, kind, title, issuer, active) values
  ('badge.community.member', 'community_badge', 'Community Member', 'ghl_native', true),
  ('badge.community.active_contributor', 'community_badge', 'Active Contributor', 'ghl_native', true),
  ('badge.community.founding_member', 'community_badge', 'Founding Member', 'ghl_native', true),
  ('badge.community.mentor', 'community_badge', 'Community Mentor', 'ghl_native', true),
  ('badge.community.top_contributor', 'community_badge', 'Top Contributor', 'ghl_native', true);
insert into lab_registry.credential_requirements (template_key, requirement)
select key, 'ghl_native' from lab_registry.credential_templates where kind = 'community_badge';

-- ================================================================= functions
create or replace function lab_private.is_staff(p_uid uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from lab.user_roles where user_id = p_uid and role = any(p_roles));
$$;

-- ---------------------------------------------------------------- academic review workflow
create or replace function lab_private.set_review(p_version uuid, p_lesson text, p_to text, p_actor uuid, p_automated boolean, p_notes text, p_issues jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_from text;
begin
  select review_status into v_from from lab_registry.lessons where version_id = p_version and lesson_id = p_lesson for update;
  if v_from is null then return lab_private.fail('not_found', 'Lesson is not in that curriculum version.'); end if;
  if p_to in ('approved','published','archived') and p_automated then
    return lab_private.fail('automated_cannot_approve', 'Automated review can recommend, never approve or publish.');
  end if;
  if p_to = 'approved' and v_from <> 'ready_for_approval' then
    return lab_private.fail('invalid_transition', 'Only a lesson marked ready for approval can be approved.');
  end if;
  if p_to = 'published' and v_from <> 'approved' then
    return lab_private.fail('invalid_transition', 'Only an approved lesson can be published.');
  end if;
  update lab_registry.lessons set review_status = p_to where version_id = p_version and lesson_id = p_lesson;
  insert into lab.lesson_reviews (version_id, lesson_id, from_status, to_status, reviewer_id, automated, notes, issues)
  values (p_version, p_lesson, v_from, p_to, p_actor, p_automated, p_notes, coalesce(p_issues, '[]'::jsonb));
  perform lab_private.audit(p_actor, 'lesson_review', p_lesson, true, jsonb_build_object('from', v_from, 'to', p_to, 'automated', p_automated));
  return jsonb_build_object('ok', true, 'lesson_id', p_lesson, 'from', v_from, 'to', p_to);
end $$;

-- Human reviewers. Only academic_reviewer may approve; admins may move lessons through review states.
create or replace function public.lab_review_lesson(p_version uuid, p_lesson_id text, p_status text, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if not lab_private.is_staff(v_uid, array['academic_reviewer','admin']) then
    perform lab_private.audit(v_uid, 'lesson_review', p_lesson_id, false, jsonb_build_object('reason', 'not_reviewer'));
    return lab_private.fail('forbidden', 'Only JOVLIS academic reviewers can review lessons.');
  end if;
  if p_status in ('approved','published') and not lab_private.is_staff(v_uid, array['academic_reviewer']) then
    return lab_private.fail('forbidden', 'Only an authorised academic reviewer can approve or publish.');
  end if;
  return lab_private.set_review(p_version, p_lesson_id, p_status, v_uid, false, p_notes, null);
end $$;

-- ---------------------------------------------------------------- outbox helper
create or replace function lab_private.enqueue(p_topic text, p_user uuid, p_aggregate text, p_payload jsonb, p_key text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into lab.integration_event_outbox (topic, user_id, aggregate_id, payload, idempotency_key)
  values (p_topic, p_user, p_aggregate, p_payload, p_key)
  on conflict (idempotency_key) do nothing returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- identity mapping
-- Only approved fields go to GHL: names, email, JOVLIS student id and programme tags.
-- No passwords, academic records, assessment detail or AI conversations.
create or replace function lab_private.ensure_student_identity(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_map lab.ghl_contact_mappings; v_email text; v_name text; v_tags text[]; v_payload jsonb;
begin
  select email, coalesce(raw_user_meta_data->>'full_name', '') into v_email, v_name from auth.users where id = p_uid;
  if v_email is null then return lab_private.fail('not_found', 'No such student.'); end if;
  insert into lab.ghl_contact_mappings (user_id, jovlis_student_id)
  values (p_uid, 'JV-' || upper(substr(md5(p_uid::text), 1, 10)))
  on conflict (user_id) do nothing;
  select * into v_map from lab.ghl_contact_mappings where user_id = p_uid;
  select coalesce(array_agg('jovlis-programme-' || lower(programme_code) order by programme_code), '{}') into v_tags
  from lab_private.entitlements(p_uid);
  v_payload := jsonb_build_object('jovlis_student_id', v_map.jovlis_student_id, 'email', v_email, 'full_name', v_name,
                                  'tags', to_jsonb(array['jovlis-student'] || v_tags), 'ghl_contact_id', v_map.ghl_contact_id);
  perform lab_private.enqueue('ghl.contact.upsert', p_uid, v_map.jovlis_student_id, v_payload,
                              'contact.upsert:' || p_uid || ':' || md5(v_payload::text));
  return jsonb_build_object('ok', true, 'jovlis_student_id', v_map.jovlis_student_id, 'ghl_contact_id', v_map.ghl_contact_id);
end $$;

-- ---------------------------------------------------------------- eligibility engine
create or replace function lab_private.requirement_met(p_uid uuid, p_req text, p_params jsonb, p_cred lab.student_credentials)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_version uuid := lab_private.published_version(); v_total int; v_done int;
begin
  if p_req = 'lessons_completed' then
    select count(*), count(lp.lesson_id) into v_total, v_done
    from lab_registry.lessons l left join lab.lesson_progress lp on lp.user_id = p_uid and lp.lesson_id = l.lesson_id
    where l.version_id = v_version and l.programme_code = p_params->>'programme' and l.level = (p_params->>'level')::int;
    return v_total > 0 and v_done = v_total;
  elsif p_req = 'level_completed_any' then
    return exists (
      select 1 from lab_registry.lessons l left join lab.lesson_progress lp on lp.user_id = p_uid and lp.lesson_id = l.lesson_id
      where l.version_id = v_version and l.level = (p_params->>'level')::int
      group by l.programme_code having count(*) > 0 and count(lp.lesson_id) = count(*));
  elsif p_req = 'competency' then
    return exists (select 1 from lab.student_competencies where user_id = p_uid and competency_key = p_params->>'key');
  elsif p_req = 'assessment_passed' then
    return exists (select 1 from lab.assessment_attempts a
      where a.user_id = p_uid and a.kind = p_params->>'kind'
        and (p_params->>'programme' is null or a.programme_code = p_params->>'programme')
        and (p_params->>'level' is null or a.level = (p_params->>'level')::int)
        and a.max_score > 0 and a.score * 100 / a.max_score >= coalesce((p_params->>'min_percent')::numeric, 70));
  elsif p_req = 'instructor_approval' then
    return p_cred.instructor_approved_by is not null;
  end if;
  return false; -- ghl_native and unknown requirements are never met here
end $$;

-- Recomputes every active template for one student. Eligibility never comes from payment alone:
-- no requirement type looks at subscriptions. Issued and revoked credentials are never downgraded.
create or replace function lab_private.evaluate_credentials(p_uid uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare t record; v_cred lab.student_credentials; v_total int; v_met int; v_new text; v_queued int := 0; r record;
begin
  for t in select * from lab_registry.credential_templates where active and issuer = 'ghl_workflow' loop
    insert into lab.student_credentials (user_id, template_key, credential_type, programme_code, level, ghl_template_ref)
    values (p_uid, t.key, t.kind, t.programme_code, t.level, t.ghl_template_ref)
    on conflict (user_id, template_key) do nothing;
    select * into v_cred from lab.student_credentials where user_id = p_uid and template_key = t.key for update;
    continue when v_cred.status in ('issued','revoked','pending_issuance','failed');
    v_total := 0; v_met := 0;
    for r in select requirement, params from lab_registry.credential_requirements where template_key = t.key loop
      v_total := v_total + 1;
      if lab_private.requirement_met(p_uid, r.requirement, r.params, v_cred) then v_met := v_met + 1; end if;
    end loop;
    v_new := case when v_total = 0 then 'not_eligible' when v_met = v_total then 'eligible' when v_met > 0 then 'in_progress' else 'not_eligible' end;
    update lab.student_credentials set status = v_new, requirements_met = v_met, requirements_total = v_total,
      eligibility_at = case when v_new = 'eligible' then coalesce(eligibility_at, now()) else eligibility_at end,
      curriculum_version_id = lab_private.published_version(), updated_at = now()
    where id = v_cred.id;
    if v_new = 'eligible' then
      perform lab_private.ensure_student_identity(p_uid);
      update lab.student_credentials set status = 'pending_issuance', sync_status = 'queued', updated_at = now() where id = v_cred.id;
      insert into lab.credential_issuance_events (credential_id, action, idempotency_key)
      values (v_cred.id, 'issue', 'issue:' || v_cred.id) on conflict (idempotency_key) do nothing;
      perform lab_private.enqueue('ghl.credential.issue', p_uid, v_cred.id::text,
        jsonb_build_object('credential_id', v_cred.id, 'template_key', t.key, 'ghl_trigger_tag', t.ghl_trigger_tag, 'ghl_template_ref', t.ghl_template_ref),
        'credential.issue:' || v_cred.id);
      insert into lab.credential_sync_logs (credential_id, event, detail) values (v_cred.id, 'queued_for_issuance', jsonb_build_object('template', t.key));
      v_queued := v_queued + 1;
    end if;
  end loop;
  return v_queued;
end $$;

-- ---------------------------------------------------------------- community entitlement
create or replace function lab_private.reconcile_community(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare g record; v_active boolean; v_graduate boolean; v_eligible boolean; v_cur text; v_changes int := 0; v_progs text[];
begin
  select coalesce(array_agg(programme_code), '{}') into v_progs from lab_private.entitlements(p_uid);
  v_active := cardinality(v_progs) > 0;
  v_graduate := exists (select 1 from lab.student_credentials where user_id = p_uid and credential_type = 'certificate' and status = 'issued');
  for g in select * from lab_registry.community_groups where active loop
    v_eligible := case g.rule
      when 'active_student' then v_active or (v_graduate and g.keep_for_alumni)
      when 'programme' then g.programme_code = any(v_progs)
      when 'graduate' then v_graduate
      else false end;
    select status into v_cur from lab.community_memberships where user_id = p_uid and group_key = g.key;
    if v_eligible and coalesce(v_cur, 'revoked') in ('revoked','pending_revoke') then
      insert into lab.community_memberships (user_id, group_key, status, reason) values (p_uid, g.key, 'pending_grant', g.rule)
      on conflict (user_id, group_key) do update set status = 'pending_grant', reason = excluded.reason, updated_at = now();
      perform lab_private.ensure_student_identity(p_uid);
      perform lab_private.enqueue('ghl.community.grant', p_uid, g.key, jsonb_build_object('group_key', g.key, 'ghl_group_ref', g.ghl_group_ref),
                                  'community.grant:' || p_uid || ':' || g.key || ':' || extract(epoch from now())::bigint);
      v_changes := v_changes + 1;
    elsif not v_eligible and v_cur in ('active','pending_grant') then
      update lab.community_memberships set status = 'pending_revoke', reason = 'no_longer_eligible', updated_at = now()
      where user_id = p_uid and group_key = g.key;
      perform lab_private.enqueue('ghl.community.revoke', p_uid, g.key, jsonb_build_object('group_key', g.key, 'ghl_group_ref', g.ghl_group_ref),
                                  'community.revoke:' || p_uid || ':' || g.key || ':' || extract(epoch from now())::bigint);
      v_changes := v_changes + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'changes', v_changes);
end $$;

-- ---------------------------------------------------------------- inbound webhooks (GHL confirmations)
-- The real receiver is an edge function that verifies the shared secret, then calls this with
-- p_signature_valid. Unsigned or duplicate events change nothing.
create or replace function lab_private.apply_ghl_webhook(p_source text, p_event_id text, p_type text, p_payload jsonb, p_signature_valid boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ev bigint; v_user uuid; v_cred lab.student_credentials; v_result text;
begin
  insert into lab.integration_webhook_events (source, external_event_id, event_type, signature_valid, payload)
  values (p_source, p_event_id, p_type, p_signature_valid, p_payload)
  on conflict (source, external_event_id) do nothing returning id into v_ev;
  if v_ev is null then return jsonb_build_object('ok', true, 'result', 'duplicate_ignored'); end if;
  if not p_signature_valid then
    update lab.integration_webhook_events set processed_at = now(), result = 'rejected_signature' where id = v_ev;
    return jsonb_build_object('ok', false, 'result', 'rejected_signature');
  end if;
  select user_id into v_user from lab.ghl_contact_mappings where ghl_contact_id = p_payload->>'contact_id';
  if v_user is null then
    v_result := 'unknown_contact';
  elsif p_type = 'credential.issued' then
    select * into v_cred from lab.student_credentials
    where user_id = v_user and template_key = p_payload->>'template_key' for update;
    if v_cred.id is null then v_result := 'unknown_credential';
    elsif v_cred.status = 'issued' then v_result := 'already_issued';
    elsif v_cred.status <> 'pending_issuance' then v_result := 'not_pending';
    else
      update lab.student_credentials set status = 'issued', issued_at = coalesce((p_payload->>'issued_at')::timestamptz, now()),
        external_ref = p_payload->>'external_ref', credential_url = p_payload->>'credential_url',
        verification_status = 'confirmed_by_webhook', sync_status = 'confirmed', updated_at = now()
      where id = v_cred.id;
      update lab.credential_issuance_events set status = 'confirmed', updated_at = now() where credential_id = v_cred.id and action = 'issue';
      insert into lab.credential_sync_logs (credential_id, event, detail) values (v_cred.id, 'issued_confirmed', jsonb_build_object('webhook', v_ev));
      perform lab_private.emit(lab_private.personal_workspace(v_user), 'credential.issued', v_user, 'credential.issued:' || v_cred.id,
                               jsonb_build_object('template', v_cred.template_key));
      v_result := 'issued';
    end if;
  elsif p_type = 'badge.community_awarded' then
    insert into lab.student_credentials (user_id, template_key, credential_type, status, issued_at, verification_status, sync_status, external_ref)
    select v_user, t.key, t.kind, 'issued', now(), 'confirmed_by_webhook', 'confirmed', p_payload->>'external_ref'
    from lab_registry.credential_templates t where t.key = p_payload->>'template_key' and t.kind = 'community_badge'
    on conflict (user_id, template_key) do nothing;
    v_result := 'community_badge_recorded';
  elsif p_type in ('community.access_granted','community.access_revoked') then
    update lab.community_memberships
       set status = case when p_type = 'community.access_granted' then 'active' else 'revoked' end, updated_at = now()
     where user_id = v_user and group_key = p_payload->>'group_key'
       and status = case when p_type = 'community.access_granted' then 'pending_grant' else 'pending_revoke' end;
    v_result := case when found then 'membership_updated' else 'no_pending_change' end;
  else
    v_result := 'ignored_type';
  end if;
  update lab.integration_webhook_events set processed_at = now(), result = v_result where id = v_ev;
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;

-- ---------------------------------------------------------------- mock GHL adapter (dev only)
-- Stands in for the edge worker that will call HighLevel. It never contacts any external system.
-- payload.simulate_failure = true makes a delivery fail so retry and dead-letter paths can be tested.
create or replace function lab_private.mock_ghl_dispatch(p_limit int default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o record; v_map lab.ghl_contact_mappings; v_sent int := 0; v_failed int := 0; v_max int := lab_private.setting_int('outbox_max_attempts', 5);
  v_err text;
begin
  if (select value #>> '{}' from lab_private.settings where key = 'ghl_adapter') is distinct from 'mock' then
    return lab_private.fail('adapter_not_mock', 'The mock dispatcher runs only when ghl_adapter = mock.');
  end if;
  for o in select * from lab.integration_event_outbox where status in ('pending','failed') and next_attempt_at <= now()
           order by (topic <> 'ghl.contact.upsert'), id limit p_limit for update skip locked loop
    v_err := null;
    select * into v_map from lab.ghl_contact_mappings where user_id = o.user_id;
    if coalesce((o.payload->>'simulate_failure')::boolean, false) then
      v_err := 'simulated_failure';
    elsif o.topic = 'ghl.contact.upsert' then
      update lab.ghl_contact_mappings set ghl_contact_id = coalesce(ghl_contact_id, 'mock-' || substr(md5(user_id::text), 1, 16)),
        match_method = coalesce(match_method, 'mock'), sync_status = 'synced', verified_at = coalesce(verified_at, now()), last_synced_at = now()
      where user_id = o.user_id;
    elsif v_map.ghl_contact_id is null then
      v_err := 'no_contact_mapping';
    elsif o.topic = 'ghl.credential.issue' then
      update lab.student_credentials set sync_status = 'accepted', updated_at = now() where id = (o.payload->>'credential_id')::uuid;
      update lab.credential_issuance_events set status = 'accepted', updated_at = now() where credential_id = (o.payload->>'credential_id')::uuid and action = 'issue';
      if lab_private.setting_int('ghl_mock_auto_confirm', 0) = 1 then
        perform lab_private.apply_ghl_webhook('mock_ghl', 'mock-' || o.id, 'credential.issued',
          jsonb_build_object('contact_id', v_map.ghl_contact_id, 'template_key', o.payload->>'template_key', 'external_ref', 'mock-cert-' || o.id), true);
      end if;
    elsif o.topic in ('ghl.community.grant','ghl.community.revoke') then
      if lab_private.setting_int('ghl_mock_auto_confirm', 0) = 1 then
        perform lab_private.apply_ghl_webhook('mock_ghl', 'mock-' || o.id,
          case when o.topic = 'ghl.community.grant' then 'community.access_granted' else 'community.access_revoked' end,
          jsonb_build_object('contact_id', v_map.ghl_contact_id, 'group_key', o.payload->>'group_key'), true);
      end if;
    end if;
    if v_err is null then
      update lab.integration_event_outbox set status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = null where id = o.id;
      v_sent := v_sent + 1;
    else
      update lab.integration_event_outbox set attempts = attempts + 1, last_error = v_err,
        status = case when attempts + 1 >= v_max then 'dead' else 'failed' end,
        next_attempt_at = now() + make_interval(mins => power(2, attempts)::int)
      where id = o.id;
      if o.topic = 'ghl.credential.issue' and o.attempts + 1 >= v_max then
        update lab.student_credentials set status = 'failed', sync_status = 'failed', updated_at = now() where id = (o.payload->>'credential_id')::uuid;
        insert into lab.credential_sync_logs (credential_id, event, detail) values ((o.payload->>'credential_id')::uuid, 'issuance_failed', jsonb_build_object('error', v_err));
      end if;
      v_failed := v_failed + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'sent', v_sent, 'failed', v_failed);
end $$;

-- Credentials accepted by GHL but never confirmed go to an admin verification queue.
create or replace function lab_private.reconcile_credentials(p_older_than interval default interval '24 hours')
returns int language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  update lab.student_credentials set verification_status = 'reconciliation_pending', updated_at = now()
  where status = 'pending_issuance' and sync_status = 'accepted' and updated_at < now() - p_older_than
    and verification_status = 'unverified';
  get diagnostics v = row_count;
  return v;
end $$;

-- ---------------------------------------------------------------- admin RPCs
create or replace function public.lab_admin_integration_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not lab_private.is_staff(v_uid, array['admin','integration_admin']) then
    return lab_private.fail('forbidden', 'Integration overview is for administrators.');
  end if;
  return jsonb_build_object('ok', true,
    'adapter', (select value #>> '{}' from lab_private.settings where key = 'ghl_adapter'),
    'outbox', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from lab.integration_event_outbox group by status) s),
    'dead_letters', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'topic', topic, 'error', last_error, 'attempts', attempts)), '[]')
                     from (select * from lab.integration_event_outbox where status = 'dead' order by id desc limit 20) d),
    'credentials', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from lab.student_credentials group by status) c),
    'verification_queue', (select count(*) from lab.student_credentials where verification_status = 'reconciliation_pending'),
    'contact_mappings', (select jsonb_build_object('total', count(*), 'synced', count(*) filter (where sync_status = 'synced')) from lab.ghl_contact_mappings),
    'webhooks', (select coalesce(jsonb_object_agg(result, n), '{}') from (select coalesce(result, 'unprocessed') result, count(*) n from lab.integration_webhook_events group by 1) w));
end $$;

create or replace function public.lab_admin_verify_credential(p_credential uuid, p_external_ref text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not lab_private.is_staff(v_uid, array['admin','integration_admin']) then
    return lab_private.fail('forbidden', 'Only administrators can verify issuance.');
  end if;
  if coalesce(length(trim(p_note)), 0) < 5 then return lab_private.fail('note_required', 'Record how issuance was checked in GoHighLevel.'); end if;
  update lab.student_credentials set status = 'issued', issued_at = coalesce(issued_at, now()), external_ref = p_external_ref,
    verification_status = 'admin_verified', sync_status = 'confirmed', updated_at = now()
  where id = p_credential and status in ('pending_issuance','failed');
  if not found then return lab_private.fail('not_pending', 'Credential is not awaiting issuance.'); end if;
  insert into lab.credential_sync_logs (credential_id, event, detail) values (p_credential, 'admin_verified', jsonb_build_object('by', v_uid, 'note', p_note));
  perform lab_private.audit(v_uid, 'credential_verify', p_credential::text, true, jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lab_admin_revoke_credential(p_credential uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_cred lab.student_credentials;
begin
  if v_uid is null or not lab_private.is_staff(v_uid, array['admin']) then
    return lab_private.fail('forbidden', 'Only administrators can revoke credentials.');
  end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then return lab_private.fail('reason_required', 'Give a reason for revocation.'); end if;
  update lab.student_credentials set status = 'revoked', revoked_at = now(), revoked_reason = p_reason, updated_at = now()
  where id = p_credential and status = 'issued' returning * into v_cred;
  if v_cred.id is null then return lab_private.fail('not_issued', 'Only an issued credential can be revoked.'); end if;
  insert into lab.credential_issuance_events (credential_id, action, idempotency_key) values (v_cred.id, 'revoke', 'revoke:' || v_cred.id);
  perform lab_private.enqueue('ghl.credential.revoke', v_cred.user_id, v_cred.id::text,
    jsonb_build_object('credential_id', v_cred.id, 'template_key', v_cred.template_key, 'external_ref', v_cred.external_ref), 'credential.revoke:' || v_cred.id);
  perform lab_private.audit(v_uid, 'credential_revoke', v_cred.id::text, true, jsonb_build_object('reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- student RPCs
create or replace function public.lab_my_credentials()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  perform lab_private.evaluate_credentials(v_uid);
  return jsonb_build_object('ok', true, 'credentials', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'key', c.template_key, 'kind', t.kind, 'title', t.title, 'programme', c.programme_code,
      'level', c.level, 'status', c.status, 'requirements_met', c.requirements_met, 'requirements_total', c.requirements_total,
      'issued_at', c.issued_at, 'credential_url', c.credential_url, 'verification', c.verification_status, 'test_fixture', t.is_test_fixture)
      order by t.kind, t.title)
    from lab.student_credentials c join lab_registry.credential_templates t on t.key = c.template_key
    where c.user_id = v_uid and (c.status <> 'not_eligible' or t.kind = 'certificate' and c.programme_code in (select programme_code from lab_private.entitlements(v_uid)))), '[]'::jsonb));
end $$;

create or replace function public.lab_my_communities()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  perform lab_private.reconcile_community(v_uid);
  return jsonb_build_object('ok', true,
    'portal_url', (select value #>> '{}' from lab_private.settings where key = 'ghl_community_portal_url'),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('key', g.key, 'name', g.name, 'programme', g.programme_code,
        'status', coalesce(m.status, 'not_member')) order by g.programme_code nulls first, g.name)
      from lab_registry.community_groups g left join lab.community_memberships m on m.group_key = g.key and m.user_id = v_uid
      where g.active), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- lectures
-- Decides access; the lecture-url edge function turns an allowed answer into a 5-minute signed URL.
create or replace function public.lab_lecture_open(p_lesson_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_lesson lab_registry.lessons; v_doc lab_registry.lecture_documents; v_max int; v_state lab.lecture_reading_state; v_sid text;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select * into v_lesson from lab_registry.lessons where version_id = lab_private.published_version() and lesson_id = p_lesson_id;
  if v_lesson.lesson_id is null then
    insert into lab.lecture_access_log (user_id, legacy_lesson_id, granted, reason) values (v_uid, p_lesson_id, false, 'not_published');
    return lab_private.fail('not_found', 'This lesson is not published.');
  end if;
  select * into v_doc from lab_registry.lecture_documents
  where legacy_lesson_id = p_lesson_id and kind = 'pdf' and review_status = 'published' order by version desc limit 1;
  if v_doc.id is null then
    insert into lab.lecture_access_log (user_id, legacy_lesson_id, granted, reason) values (v_uid, p_lesson_id, false, 'no_published_lecture');
    return lab_private.fail('no_lecture', 'The lecture for this lesson has not been published yet.');
  end if;
  select max(max_level) into v_max from lab_private.entitlements(v_uid) where programme_code = v_lesson.programme_code;
  if coalesce(v_max, 0) < v_lesson.level then
    insert into lab.lecture_access_log (user_id, document_id, legacy_lesson_id, granted, reason) values (v_uid, v_doc.id, p_lesson_id, false, 'not_entitled');
    perform lab_private.audit(v_uid, 'lecture_open', p_lesson_id, false, jsonb_build_object('reason', 'not_entitled'));
    return lab_private.fail('not_entitled', 'Your plan does not include this lecture.');
  end if;
  select * into v_state from lab.lecture_reading_state where user_id = v_uid and document_id = v_doc.id;
  select jovlis_student_id into v_sid from lab.ghl_contact_mappings where user_id = v_uid;
  insert into lab.lecture_access_log (user_id, document_id, legacy_lesson_id, granted) values (v_uid, v_doc.id, p_lesson_id, true);
  return jsonb_build_object('ok', true, 'document_id', v_doc.id, 'bucket', v_doc.storage_bucket, 'path', v_doc.storage_path,
    'version', v_doc.version, 'pages', v_doc.page_count, 'ttl_seconds', lab_private.setting_int('lecture_url_ttl_seconds', 300),
    'watermark', coalesce(v_sid, 'JOVLIS student') || ' · ' || (select email from auth.users where id = v_uid) || ' · ' || to_char(now(), 'YYYY-MM-DD HH24:MI') || ' UTC',
    'last_page', coalesce(v_state.last_page, 1), 'bookmarks', coalesce(to_jsonb(v_state.bookmarks), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'page', n.page, 'body', n.body) order by n.page, n.created_at)
                       from lab.lecture_notes n where n.user_id = v_uid and n.document_id = v_doc.id), '[]'::jsonb),
    'exercises', coalesce((select jsonb_agg(jsonb_build_object('key', e.key, 'title', e.title)) from lab_registry.exercises e where e.lesson_id = p_lesson_id), '[]'::jsonb));
end $$;

create or replace function lab_private.can_read_document(p_uid uuid, p_doc uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from lab_registry.lecture_documents d
    join lab_registry.lessons l on l.lesson_id = d.legacy_lesson_id and l.version_id = lab_private.published_version()
    join lab_private.entitlements(p_uid) e on e.programme_code = l.programme_code and e.max_level >= l.level
    where d.id = p_doc and d.kind = 'pdf' and d.review_status = 'published');
$$;

create or replace function public.lab_lecture_save_state(p_document uuid, p_last_page int, p_bookmarks int[] default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if not lab_private.can_read_document(v_uid, p_document) then return lab_private.fail('not_entitled', 'You cannot access this lecture.'); end if;
  if p_last_page < 1 then return lab_private.fail('invalid_page', 'Page must be 1 or more.'); end if;
  insert into lab.lecture_reading_state (user_id, document_id, last_page, bookmarks)
  values (v_uid, p_document, p_last_page, coalesce(p_bookmarks[1:200], '{}'))
  on conflict (user_id, document_id) do update set last_page = excluded.last_page,
    bookmarks = coalesce(p_bookmarks[1:200], lab.lecture_reading_state.bookmarks), updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.lab_lecture_add_note(p_document uuid, p_page int, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if not lab_private.can_read_document(v_uid, p_document) then return lab_private.fail('not_entitled', 'You cannot access this lecture.'); end if;
  if coalesce(length(trim(p_body)), 0) = 0 or length(p_body) > 4000 then return lab_private.fail('invalid_note', 'Notes must be 1 to 4,000 characters.', '{"field":"body"}'); end if;
  if (select count(*) from lab.lecture_notes where user_id = v_uid and document_id = p_document) >= 500 then
    return lab_private.fail('storage_limit', 'You have reached the note limit for this lecture.');
  end if;
  insert into lab.lecture_notes (user_id, document_id, page, body) values (v_uid, p_document, greatest(p_page, 1), p_body) returning id into v_id;
  return jsonb_build_object('ok', true, 'note_id', v_id);
end $$;

-- Staff: register a generated or uploaded lecture file (the file itself goes to storage via the service role).
create or replace function public.lab_admin_register_lecture(p_lesson_id text, p_kind text, p_path text, p_sha256 text, p_pages int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ver int; v_id uuid; v_uuid uuid;
begin
  if v_uid is null or not lab_private.is_staff(v_uid, array['admin','academic_reviewer']) then
    return lab_private.fail('forbidden', 'Only JOVLIS staff can register lectures.');
  end if;
  if p_kind not in ('pptx','pdf') then return lab_private.fail('invalid_kind', 'Kind must be pptx or pdf.'); end if;
  select lesson_uuid into v_uuid from lab_registry.lesson_identities where legacy_lesson_id = p_lesson_id;
  if v_uuid is null then return lab_private.fail('not_found', 'Unknown lesson.'); end if;
  select coalesce(max(version), 0) + 1 into v_ver from lab_registry.lecture_documents where legacy_lesson_id = p_lesson_id and kind = p_kind;
  insert into lab_registry.lecture_documents (legacy_lesson_id, lesson_uuid, kind, version, storage_bucket, storage_path, sha256, page_count)
  values (p_lesson_id, v_uuid, p_kind, v_ver, case when p_kind = 'pdf' then 'lecture-pdfs' else 'lecture-sources' end, p_path, p_sha256, p_pages)
  returning id into v_id;
  perform lab_private.audit(v_uid, 'lecture_register', p_lesson_id, true, jsonb_build_object('document', v_id, 'kind', p_kind, 'version', v_ver));
  return jsonb_build_object('ok', true, 'document_id', v_id, 'version', v_ver);
end $$;

-- Staff: approve or publish a lecture file. Publishing needs the lesson itself approved by an academic reviewer.
create or replace function public.lab_admin_set_lecture_status(p_document uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_doc lab_registry.lecture_documents; v_lesson_status text;
begin
  if v_uid is null or not lab_private.is_staff(v_uid, array['academic_reviewer']) then
    return lab_private.fail('forbidden', 'Only an authorised academic reviewer can approve or publish lectures.');
  end if;
  select * into v_doc from lab_registry.lecture_documents where id = p_document for update;
  if v_doc.id is null then return lab_private.fail('not_found', 'Unknown document.'); end if;
  if p_status = 'published' then
    if v_doc.review_status <> 'approved' then return lab_private.fail('invalid_transition', 'Approve the lecture file before publishing it.'); end if;
    select review_status into v_lesson_status from lab_registry.lessons where version_id = lab_private.published_version() and lesson_id = v_doc.legacy_lesson_id;
    if coalesce(v_lesson_status, 'draft') not in ('approved','published') then
      return lab_private.fail('lesson_not_approved', 'The lesson must be academically approved before its lecture is published.');
    end if;
  elsif p_status not in ('under_review','approved','archived') then
    return lab_private.fail('invalid_status', 'Unknown status.');
  end if;
  update lab_registry.lecture_documents set review_status = p_status,
    approved_by = case when p_status = 'approved' then v_uid else approved_by end,
    approved_at = case when p_status = 'approved' then now() else approved_at end,
    published_at = case when p_status = 'published' then now() else published_at end
  where id = p_document;
  perform lab_private.audit(v_uid, 'lecture_status', p_document::text, true, jsonb_build_object('to', p_status));
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on all functions in schema lab_private from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'lab\_%' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
