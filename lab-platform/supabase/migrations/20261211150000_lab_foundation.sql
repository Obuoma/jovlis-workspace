-- JOVLIS Simulation Lab foundation (Phase 1C/1D/1E).
-- Development project only (jovlis-dev). Reversible: see ../rollback/20261211150000_lab_foundation.down.sql
--
-- Design:
--   * Tables live in schemas that the Data API does NOT expose (lab_registry, lab, lab_private).
--   * Students reach data only through SECURITY DEFINER functions in `public` named lab_*,
--     each of which calls lab_private.authorize() before any protected operation.
--   * RLS is enabled on every table as a second line of defence (no policies = deny for API roles).

create schema if not exists lab_registry;
create schema if not exists lab;
create schema if not exists lab_private;
revoke all on schema lab_registry, lab, lab_private from public, anon, authenticated;

-- ---------------------------------------------------------------- registry
create table lab_registry.programmes (
  code text primary key check (code in ('VA','SA','DM','CR','AI')),
  key text not null unique,
  slug text not null unique,
  name text not null,
  position int not null
);

create table lab_registry.levels (
  level int primary key check (level between 1 and 5),
  name text not null unique
);

create table lab_registry.plans (
  code text primary key,
  name text not null,
  max_level int not null references lab_registry.levels(level),
  programme_allowance int not null check (programme_allowance between 1 and 5),
  monthly_usd numeric(10,2),
  annual_discount_pct int check (annual_discount_pct between 0 and 100),
  is_legacy boolean not null default false,
  active boolean not null default true,
  notes text
);

create table lab_registry.curriculum_versions (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  source_version text,
  bundle_sha256 text not null unique,
  state text not null default 'draft' check (state in ('draft','under_review','approved','published','archived')),
  is_test_fixture boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  state_changed_at timestamptz not null default now(),
  state_changed_by uuid
);
-- Only one published version at a time.
create unique index curriculum_one_published on lab_registry.curriculum_versions ((state)) where state = 'published';

create table lab_registry.learning_models (
  version_id uuid not null references lab_registry.curriculum_versions(id) on delete cascade,
  programme_code text not null references lab_registry.programmes(code),
  level int not null references lab_registry.levels(level),
  hours int not null check (hours > 0),
  theory_pct int not null, guided_pct int not null, simulation_pct int not null, project_pct int not null,
  pass_pct int,
  grade_weights jsonb,
  level_project text,
  diagnostic text,
  module_assessment text,
  progression text,
  survey_items jsonb,
  primary key (version_id, programme_code, level),
  check (theory_pct + guided_pct + simulation_pct + project_pct = 100)
);

create table lab_registry.applications (
  key text primary key,
  name text not null,
  app_group text not null,
  build_status text not null default 'planned' check (build_status in ('planned','in_development','implemented','tested','awaiting_approval','production_ready')),
  phase int
);

create table lab_registry.lessons (
  version_id uuid not null references lab_registry.curriculum_versions(id) on delete cascade,
  lesson_id text not null,
  programme_code text not null references lab_registry.programmes(code),
  level int not null references lab_registry.levels(level),
  module_no int not null check (module_no between 1 and 25),
  position int not null check (position between 1 and 5),
  title text not null,
  application_key text references lab_registry.applications(key),
  unlock_condition text,
  scenario_id text,
  recommended_minutes int,
  source_status text,
  permission_review_required boolean not null default true,
  content jsonb not null default '{}'::jsonb, -- task, expected evidence, rubric (protected: never returned to students wholesale)
  primary key (version_id, lesson_id),
  unique (version_id, programme_code, module_no, position),
  check (level = ((module_no - 1) / 5) + 1)
);
create index on lab_registry.lessons (lesson_id);

create table lab_registry.lesson_prerequisites (
  version_id uuid not null,
  lesson_id text not null,
  requires_lesson_id text not null,
  primary key (version_id, lesson_id, requires_lesson_id),
  foreign key (version_id, lesson_id) references lab_registry.lessons(version_id, lesson_id) on delete cascade,
  foreign key (version_id, requires_lesson_id) references lab_registry.lessons(version_id, lesson_id) on delete cascade,
  check (lesson_id <> requires_lesson_id)
);

create table lab_registry.features (
  key text primary key, -- permission key from the curriculum, e.g. crm.contacts
  application_key text references lab_registry.applications(key),
  name text,
  required_competency text
);

create table lab_registry.lesson_permissions (
  version_id uuid not null,
  lesson_id text not null,
  feature_key text not null references lab_registry.features(key),
  primary key (version_id, lesson_id, feature_key),
  foreign key (version_id, lesson_id) references lab_registry.lessons(version_id, lesson_id) on delete cascade
);
create index on lab_registry.lesson_permissions (feature_key);

create table lab_registry.bridge_workshops (
  version_id uuid not null references lab_registry.curriculum_versions(id) on delete cascade,
  id text not null,
  programme_code text not null references lab_registry.programmes(code),
  level int not null,
  before_lesson text not null,
  feature_key text,
  title text not null,
  content jsonb not null default '{}'::jsonb,
  primary key (version_id, id)
);

create table lab_registry.competencies (
  key text primary key,
  name text not null,
  programme_code text references lab_registry.programmes(code),
  provisional boolean not null default true,
  description text
);

create table lab_registry.exercises (
  key text primary key,
  lesson_id text not null,
  application_key text not null references lab_registry.applications(key),
  feature_key text not null references lab_registry.features(key),
  competency_key text references lab_registry.competencies(key),
  title text not null,
  instructions jsonb not null,
  validator text not null, -- name of the deterministic validator
  is_test_fixture boolean not null default false
);

-- Mapping from the older production curriculum (tracks/tiers) to the new programmes/levels.
create table lab_registry.legacy_curriculum_map (
  legacy_track_code text not null,
  legacy_tier_rank int not null,
  programme_code text not null references lab_registry.programmes(code),
  max_new_level int not null references lab_registry.levels(level),
  status text not null default 'needs_review' check (status in ('needs_review','approved')),
  notes text,
  primary key (legacy_track_code, legacy_tier_rank)
);

create table lab_registry.synthetic_companies (
  id text primary key,
  dataset_version text not null,
  name text not null,
  industry text not null,
  country text not null,
  employees int not null,
  revenue_band text not null,
  domain text not null check (domain like '%.example'),
  challenge text not null
);

create table lab_registry.synthetic_people (
  id text primary key,
  dataset_version text not null,
  company_id text not null references lab_registry.synthetic_companies(id),
  first_name text not null,
  last_name text not null,
  title text not null,
  email text not null check (email like '%@%.example'),
  phone_sim text not null check (phone_sim like 'SIM-%')
);

-- ---------------------------------------------------------------- student data
create table lab.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('student','instructor','admin')),
  primary key (user_id, role)
);

create table lab.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_code text not null references lab_registry.plans(code),
  status text not null check (status in ('trialing','active','past_due','cancelled','expired')),
  billing_interval text not null check (billing_interval in ('month','year','one_time')),
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  grace_until timestamptz,
  cancel_at_period_end boolean not null default false,
  provider text not null default 'mock' check (provider in ('mock','legacy','ghl','stripe','paystack','flutterwave','other')),
  provider_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_ref)
);
create index on lab.subscriptions (user_id, status);

create table lab.subscription_programmes (
  subscription_id uuid not null references lab.subscriptions(id) on delete cascade,
  programme_code text not null references lab_registry.programmes(code),
  primary key (subscription_id, programme_code)
);

-- Append-only billing history. Every provider event lands here first (idempotent on provider + event id).
create table lab.billing_events (
  id bigint generated always as identity primary key,
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  user_id uuid references auth.users(id),
  subscription_id uuid references lab.subscriptions(id),
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  outcome text,
  unique (provider, provider_event_id)
);

create table lab.legacy_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  programme_code text not null references lab_registry.programmes(code),
  max_level int not null references lab_registry.levels(level),
  source text not null, -- e.g. legacy package code
  valid_until timestamptz,
  created_at timestamptz not null default now()
);

create table lab.lesson_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id text not null, -- stable id: survives curriculum versions
  completed_at timestamptz not null default now(),
  source text not null default 'lab',
  primary key (user_id, lesson_id)
);

create table lab.student_competencies (
  user_id uuid not null references auth.users(id) on delete cascade,
  competency_key text not null references lab_registry.competencies(key),
  achieved_at timestamptz not null default now(),
  evidence_session uuid,
  primary key (user_id, competency_key)
);

create table lab.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'personal' check (kind in ('personal','company','assessment')),
  company_id text references lab_registry.synthetic_companies(id),
  created_at timestamptz not null default now()
);
create unique index one_personal_workspace on lab.workspaces (owner_id) where kind = 'personal';

create table lab.workspace_members (
  workspace_id uuid not null references lab.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','member','viewer','instructor')),
  primary key (workspace_id, user_id)
);

create table lab.practice_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references lab.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  exercise_key text not null references lab_registry.exercises(key),
  lesson_id text not null,
  mode text not null check (mode in ('guided','free','workplace','assessment')),
  status text not null default 'open' check (status in ('open','submitted','reset')),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  result jsonb,
  passed boolean
);
create index on lab.practice_sessions (user_id, started_at desc);
create index on lab.practice_sessions (workspace_id);

create table lab.workplace_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references lab.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  lesson_id text,
  exercise_key text references lab_registry.exercises(key),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  due_at timestamptz,
  status text not null default 'not_started' check (status in ('not_started','in_progress','submitted','done')),
  created_at timestamptz not null default now()
);

create table lab.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references lab.workspaces(id) on delete cascade,
  session_id uuid references lab.practice_sessions(id) on delete set null,
  first_name text not null check (length(first_name) between 1 and 80),
  last_name text not null check (length(last_name) between 1 and 80),
  email text not null check (email ~* '^[a-z0-9._%+-]+@[a-z0-9.-]+\.example$'),
  lifecycle_stage text not null check (lifecycle_stage in ('lead','prospect','customer','former_customer')),
  source text,
  notes text check (length(notes) <= 2000),
  version int not null default 1,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, email)
);
create index on lab.crm_contacts (workspace_id, created_at desc);

create table lab.domain_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references lab.workspaces(id) on delete cascade,
  event_type text not null,
  schema_version int not null default 1,
  actor_id uuid not null,
  idempotency_key text not null unique,
  payload jsonb not null,
  occurred_at timestamptz not null default now()
);
create index on lab.domain_events (workspace_id, occurred_at desc);

create table lab.audit_logs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  action text not null,
  target text,
  allowed boolean,
  detail jsonb
);
create index on lab.audit_logs (actor_id, at desc);

create table lab.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table lab.assessment_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('diagnostic','knowledge_check','module','practical','post_level','capstone')),
  programme_code text references lab_registry.programmes(code),
  level int,
  lesson_id text,
  score numeric, max_score numeric,
  detail jsonb,
  created_at timestamptz not null default now()
);

create table lab.survey_responses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  programme_code text not null references lab_registry.programmes(code),
  level int not null references lab_registry.levels(level),
  phase text not null check (phase in ('pre','post')),
  item_no int not null,
  score int not null check (score between 1 and 5),
  created_at timestamptz not null default now(),
  unique (user_id, programme_code, level, phase, item_no)
);

create table lab.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  provider text not null default 'mock',
  model text,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(10,5) not null default 0,
  at timestamptz not null default now()
);

create table lab_private.settings (
  key text primary key,
  value jsonb not null
);

-- RLS on everything (no API policies: API roles cannot touch these tables directly).
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_tables where schemaname in ('lab_registry','lab','lab_private') loop
    execute format('alter table %I.%I enable row level security', r.schemaname, r.tablename);
  end loop;
end $$;

-- Audit rows are append-only even for the definer functions' owner role on the API path.
revoke update, delete on lab.audit_logs, lab.billing_events from public;

-- ---------------------------------------------------------------- seeds that are not curriculum
insert into lab_registry.programmes (code, key, slug, name, position) values
  ('VA','virtual_assistance','virtual-assistance','Virtual Assistance',1),
  ('SA','sales_lead_generation','sales-lead-generation','Sales & Lead Generation',2),
  ('DM','digital_marketing','digital-marketing','Digital Marketing',3),
  ('CR','crm_operations','crm-operations','CRM & Customer Success',4),
  ('AI','business_automation_ai','automation-ai','Business Automation & AI',5);

insert into lab_registry.levels values (1,'Beginner'),(2,'Intermediate'),(3,'Professional'),(4,'Specialist'),(5,'Master Practitioner');

-- Official plans (Joy, 11 Dec 2026). Prices are reference data; billing amounts come from the payment provider.
insert into lab_registry.plans (code, name, max_level, programme_allowance, monthly_usd, annual_discount_pct, is_legacy) values
  ('starter','Starter',1,1,19.99,10,false),
  ('professional','Professional',2,1,34.99,15,false),
  ('advanced','Advanced',3,1,49.99,20,false),
  ('expert','Expert',4,3,79.99,25,false),
  ('mastery','Mastery',5,5,99.99,30,false);
-- Legacy one-time packages: preserved for existing students, never sold through the lab.
insert into lab_registry.plans (code, name, max_level, programme_allowance, monthly_usd, annual_discount_pct, is_legacy, active, notes) values
  ('legacy-starter','Starter (legacy one-time)',1,1,null,null,true,false,'NGN 120,000 one-time; Tier 1 only'),
  ('legacy-professional','Professional (legacy one-time)',2,1,null,null,true,false,'NGN 250,000 one-time; Tier 1 + 2'),
  ('legacy-advanced','Advanced (legacy one-time)',3,1,null,null,true,false,'NGN 400,000 one-time; all tiers of one course. New-level mapping needs review'),
  ('legacy-career-accelerator','Career Accelerator (legacy one-time)',3,3,null,null,true,false,'NGN 650,000 one-time; all tiers of 3 courses. New-level mapping needs review'),
  ('legacy-accelerator-plus','Accelerator+ (legacy one-time)',3,5,null,null,true,false,'NGN 800,000 one-time; every tier of every course. New-level mapping needs review');

insert into lab_registry.legacy_curriculum_map (legacy_track_code, legacy_tier_rank, programme_code, max_new_level, notes) values
  ('VA',1,'VA',1,'Proposed'),('VA',2,'VA',2,'Proposed'),('VA',3,'VA',3,'Proposed'),('VA',4,'VA',3,'Proposed'),
  ('SA',1,'SA',1,'Proposed'),('SA',2,'SA',2,'Proposed'),('SA',3,'SA',3,'Proposed'),('SA',4,'SA',3,'Proposed'),
  ('DM',1,'DM',1,'Proposed'),('DM',2,'DM',2,'Proposed'),('DM',3,'DM',3,'Proposed'),('DM',4,'DM',3,'Proposed'),
  ('CR',1,'CR',1,'Proposed'),('CR',2,'CR',2,'Proposed'),('CR',3,'CR',3,'Proposed'),('CR',4,'CR',3,'Proposed'),
  ('AI',1,'AI',1,'Proposed'),('AI',2,'AI',2,'Proposed'),('AI',3,'AI',3,'Proposed'),('AI',4,'AI',3,'Proposed');

insert into lab_private.settings values
  ('past_due_grace_days', '7'::jsonb),
  ('ai_monthly_allowance_usd', '0'::jsonb),  -- paid AI not approved: allowance 0 means mock/deterministic only
  ('max_contacts_per_workspace', '5000'::jsonb);
