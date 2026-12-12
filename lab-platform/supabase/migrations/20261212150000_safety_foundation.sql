-- JOVLIS Lab Phase 1: four environments, approved dataset registry, approved-data guard at the server
-- boundary, safety events + moderation queue, scenario entitlement checks. DEV ONLY (jovlis-dev).
-- The guard rules mirror virtual-workplace/src/safety/guard.ts (tests: safetyGuard.test.ts and
-- tests/safety_suite.sql). Blocked values are never stored: only kinds, rule names and a redacted preview.

-- ---------------------------------------------------------------- environments
create table if not exists lab.environments (
  key text primary key,
  name text not null,
  status text not null check (status in ('active', 'planned')),
  sort int not null,
  description text not null,
  assistance jsonb not null,   -- what help is available
  assessment jsonb not null,   -- how work is judged
  modes text[] not null         -- scenario modes allowed in this environment
);
alter table lab.environments enable row level security;

insert into lab.environments (key, name, status, sort, description, assistance, assessment, modes) values
  ('learning', 'Learning Lab', 'active', 1,
   'Lecture, demonstration, Build Along, Your Turn and independent practice with feedback.',
   '{"assistant": true, "hints": true, "playbook": true, "academy": true, "step_checklist": true}',
   '{"graded": false, "feedback": "immediate"}', array['guided', 'free']),
  ('simulation', 'Simulation Lab', 'active', 2,
   'Employment at a fictional company: manager briefs, deadlines, approved datasets and consequences. No step-by-step checklists.',
   '{"assistant": "workplace_only", "hints": false, "playbook": true, "academy": false, "step_checklist": false}',
   '{"graded": false, "feedback": "performance_review"}', array['workplace']),
  ('project', 'Project Lab', 'planned', 3,
   'Cross-programme team projects with a project manager, roles and shared deliverables. Planned: not open to students yet.',
   '{"assistant": "project_manager", "hints": false, "playbook": true, "academy": false, "step_checklist": false}',
   '{"graded": true, "feedback": "individual_and_team"}', array[]::text[]),
  ('assessment', 'Assessment Centre', 'active', 4,
   'Independent, sealed, server-graded assessments. No tutors, hints, Playbook or answer guides.',
   '{"assistant": false, "hints": false, "playbook": false, "academy": false, "step_checklist": false}',
   '{"graded": true, "feedback": "after_submission", "server_graded": true, "read_only_after_submit": true}', array['assessment'])
on conflict (key) do update set name = excluded.name, status = excluded.status, sort = excluded.sort, description = excluded.description,
  assistance = excluded.assistance, assessment = excluded.assessment, modes = excluded.modes;

alter table lab.ws_workspaces add column if not exists environment text not null default 'simulation' references lab.environments(key);
update lab.ws_workspaces set environment = 'assessment' where type = 'assessment' and environment <> 'assessment';

-- Scenario catalogue on the server: which programme and level a scenario needs.
create table if not exists lab_registry.scenarios (
  key text primary key,
  programme text not null,
  min_level int not null,
  title text not null
);
alter table lab_registry.scenarios enable row level security;
insert into lab_registry.scenarios values
  ('sa.outbound_campaign', 'SA', 1, 'Outbound campaign: from lead list to booked meetings'),
  ('sa.pipeline_followup', 'SA', 1, 'Follow-up: weekly pipeline review'),
  ('cr.deliverability_recovery', 'CR', 2, 'Incident: a problematic campaign and reputation recovery'),
  ('va.exec_meeting', 'VA', 1, 'Executive meeting request')
on conflict (key) do update set programme = excluded.programme, min_level = excluded.min_level, title = excluded.title;

-- the credential vault is a workplace application like the others
insert into lab_registry.workplace_apps (key, name, programmes, min_level, implemented)
values ('vault', 'Credential Vault', array['VA', 'SA', 'DM', 'CR', 'AI'], 1, true)
on conflict (key) do update set implemented = true;

create or replace function lab_private.is_admin_view(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select lab_private.has_role(p_uid, 'admin') and not exists (select 1 from lab_private.preview(p_uid) where mode = 'student');
$$;

-- Server-side entitlement for a scenario: programme and level from the subscription (or admin preview).
create or replace function lab_private.scenario_allowed(p_uid uuid, p_scenario text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_s lab_registry.scenarios;
begin
  if p_scenario is null then return jsonb_build_object('allowed', true); end if;
  if lab_private.is_admin_view(p_uid) then return jsonb_build_object('allowed', true, 'unlocked_by', 'admin'); end if;
  select * into v_s from lab_registry.scenarios where key = p_scenario;
  if not found then return jsonb_build_object('allowed', false, 'reason', 'unknown_scenario'); end if;
  if exists (select 1 from lab_private.entitlements(p_uid) e where e.programme_code = v_s.programme and e.max_level >= v_s.min_level) then
    return jsonb_build_object('allowed', true, 'unlocked_by', 'subscription');
  end if;
  if not exists (select 1 from lab_private.entitlements(p_uid)) then return jsonb_build_object('allowed', false, 'reason', 'subscription_inactive'); end if;
  return jsonb_build_object('allowed', false, 'reason', 'not_enrolled', 'programme', v_s.programme, 'level', v_s.min_level);
end $$;

-- Every new workspace: an assessment lives in the Assessment Centre; a scenario needs the entitlement.
create or replace function lab_private.ws_workspace_guard_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_dec jsonb; v_env lab.environments;
begin
  if new.type = 'assessment' then new.environment := 'assessment'; end if;
  if new.environment = 'assessment' and new.type <> 'assessment' then
    raise exception using errcode = 'P0001', message = 'environment_refused', detail = 'Only assessment workspaces belong in the Assessment Centre.';
  end if;
  select * into v_env from lab.environments where key = new.environment;
  if v_env.status = 'planned' and not lab_private.is_admin_view(new.owner_id) then
    raise exception using errcode = 'P0001', message = 'environment_refused', detail = v_env.name || ' is planned and not open yet.';
  end if;
  v_dec := lab_private.scenario_allowed(new.owner_id, new.scenario_key);
  if not (v_dec->>'allowed')::boolean then
    raise exception using errcode = 'P0001', message = 'scenario_refused', detail = v_dec::text;
  end if;
  return new;
end $$;
drop trigger if exists ws_workspace_guard on lab.ws_workspaces;
create trigger ws_workspace_guard before insert on lab.ws_workspaces for each row execute function lab_private.ws_workspace_guard_trg();

-- ---------------------------------------------------------------- approved dataset registry
create table if not exists lab.datasets (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  title text not null,
  company text not null,
  description text not null,
  current_version int not null default 1,
  permitted_transformations text[] not null,
  programmes text[] not null,
  min_level int not null default 1,
  status text not null default 'approved' check (status in ('approved', 'draft', 'retired')),
  approved_by text not null default 'JOVLIS (synthetic, generated)',
  created_at timestamptz not null default now()
);
create table if not exists lab.dataset_versions (
  dataset_id uuid not null references lab.datasets(id),
  version int not null,
  generator text not null,
  record_count int,
  fingerprint text,           -- for fixed files; generated datasets are fingerprinted per instance
  notes text,
  created_at timestamptz not null default now(),
  primary key (dataset_id, version)
);
create table if not exists lab.dataset_instances (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references lab.datasets(id),
  version int not null,
  workspace_id uuid not null unique references lab.ws_workspaces(id),
  owner_id uuid not null,
  seed text not null,
  generator text not null,
  fingerprint text not null,
  record_count int not null,
  emails text[] not null,
  phone_keys text[] not null,
  issued_by text not null default 'server',
  created_at timestamptz not null default now()
);
create table if not exists lab.dataset_imports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  workspace_id uuid,
  instance_id uuid references lab.dataset_instances(id),
  file_name text,
  fingerprint text,
  rows int not null default 0,
  approved_rows int not null default 0,
  unknown_rows int not null default 0,
  matched text not null check (matched in ('approved', 'approved_subset', 'partly_unapproved', 'no_dataset')),
  at timestamptz not null default clock_timestamp()
);
alter table lab.datasets enable row level security;
alter table lab.dataset_versions enable row level security;
alter table lab.dataset_instances enable row level security;
alter table lab.dataset_imports enable row level security;

insert into lab.datasets (key, title, company, description, permitted_transformations, programmes, min_level) values
  ('sa.outbound_campaign:leads', 'Logistics Expo lead list', 'Lumenstack',
   '150 fictional prospects with deliberate quality issues (duplicates, role addresses, bad syntax, mixed phone formats) and a suppression list. Generated per workspace from the workspace seed.',
   array['clean', 'merge_duplicates', 'format', 'validate', 'segment', 'tag', 'enrich_from_fictional_directory', 'export_within_lab'], array['SA', 'CR'], 1),
  ('cr.deliverability_recovery:leads', 'Promotional campaign audience', 'Lumenstack',
   'Fictional audience behind a problematic campaign, generated per workspace from the workspace seed.',
   array['clean', 'merge_duplicates', 'format', 'validate', 'segment', 'tag', 'suppress', 'export_within_lab'], array['CR'], 2),
  ('workplace.kestrelvine', 'Kestrel & Vine company records', 'Kestrel & Vine',
   'The synthetic company loaded into every programme workspace (contacts, mail, calendar, documents).',
   array['clean', 'merge_duplicates', 'format', 'segment', 'tag', 'enrich_from_fictional_directory'], array['VA', 'SA', 'DM', 'CR', 'AI'], 1)
on conflict (key) do nothing;
insert into lab.dataset_versions (dataset_id, version, generator, record_count, notes)
select id, 1, case key when 'workplace.kestrelvine' then 'workplace-seed@1' else 'lumenstack-leads@2026-12-12.1' end,
       case key when 'workplace.kestrelvine' then null else 150 end, 'Initial approved version'
from lab.datasets on conflict do nothing;

create or replace function lab_private.dataset_key_for(p_scenario text) returns text
language sql immutable set search_path = '' as $$
  select case p_scenario when 'sa.outbound_campaign' then 'sa.outbound_campaign:leads'
                         when 'cr.deliverability_recovery' then 'cr.deliverability_recovery:leads' else null end;
$$;

-- Called only by the lab-dataset Edge Function (service role) after it regenerated the dataset itself.
create or replace function public.lab_dataset_register_instance(p_user uuid, p_workspace uuid, p_generator text, p_fingerprint text,
  p_rows int, p_emails text[], p_phone_keys text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ws lab.ws_workspaces; v_ds lab.datasets; v_inst lab.dataset_instances;
begin
  select * into v_ws from lab.ws_workspaces where id = p_workspace and owner_id = p_user;
  if not found then return lab_private.fail('not_found', 'Workspace not found.'); end if;
  select * into v_ds from lab.datasets where key = lab_private.dataset_key_for(v_ws.scenario_key) and status = 'approved';
  if not found then return lab_private.fail('no_dataset', 'This workspace has no approved dataset.'); end if;
  insert into lab.dataset_instances (dataset_id, version, workspace_id, owner_id, seed, generator, fingerprint, record_count, emails, phone_keys)
  values (v_ds.id, v_ds.current_version, v_ws.id, p_user, v_ws.seed, p_generator, p_fingerprint, p_rows, p_emails, p_phone_keys)
  on conflict (workspace_id) do update set generator = excluded.generator, fingerprint = excluded.fingerprint, record_count = excluded.record_count,
     emails = excluded.emails, phone_keys = excluded.phone_keys
  returning * into v_inst;
  perform lab_private.audit(p_user, 'dataset.issued', v_ds.key, true, jsonb_build_object('workspace', v_ws.id, 'fingerprint', p_fingerprint, 'rows', p_rows));
  return jsonb_build_object('ok', true, 'instance', jsonb_build_object('id', v_inst.id, 'dataset', v_ds.key, 'title', v_ds.title, 'company', v_ds.company,
    'version', v_inst.version, 'fingerprint', v_inst.fingerprint, 'rows', v_inst.record_count, 'permitted_transformations', v_ds.permitted_transformations));
end $$;

create or replace function public.lab_dataset_workspace(p_user uuid, p_workspace uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('ok', true, 'scenario_key', w.scenario_key, 'seed', w.seed, 'dataset', lab_private.dataset_key_for(w.scenario_key))
     from lab.ws_workspaces w where w.id = p_workspace and w.owner_id = p_user), lab_private.fail('not_found', 'Workspace not found.'));
$$;

-- The student's view of the dataset issued to a workspace (no contact lists).
create or replace function public.lab_dataset_instance(p_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); r jsonb;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select jsonb_build_object('id', i.id, 'dataset', d.key, 'title', d.title, 'company', d.company, 'version', i.version, 'fingerprint', i.fingerprint,
     'rows', i.record_count, 'permitted_transformations', d.permitted_transformations, 'issued_at', i.created_at,
     'imports', (select coalesce(jsonb_agg(jsonb_build_object('file', x.file_name, 'rows', x.rows, 'matched', x.matched, 'at', x.at) order by x.at desc), '[]') from lab.dataset_imports x where x.instance_id = i.id))
  into r from lab.dataset_instances i join lab.datasets d on d.id = i.dataset_id where i.workspace_id = p_workspace and i.owner_id = v_uid;
  return jsonb_build_object('ok', true, 'instance', r);
end $$;

-- Import history: compares the imported contacts with the approved instance (row data itself is checked by the guard on save).
create or replace function public.lab_dataset_import(p_workspace uuid, p_file_name text, p_fingerprint text, p_emails text[], p_phone_keys text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_inst lab.dataset_instances; v_rows int; v_ok int; v_matched text; v_id uuid;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  perform lab_private.ws_check(v_uid, p_workspace);
  select * into v_inst from lab.dataset_instances where workspace_id = p_workspace and owner_id = v_uid;
  v_rows := coalesce(array_length(p_emails, 1), 0);
  if v_inst.id is null then
    v_ok := (select count(*) from unnest(p_emails) e where e ~* '(\.|@)(example|test|invalid)$');
    v_matched := 'no_dataset';
  else
    v_ok := (select count(*) from unnest(p_emails) e where lower(e) = any (v_inst.emails));
    v_matched := case when p_fingerprint = v_inst.fingerprint or (v_ok = v_rows and coalesce(p_phone_keys <@ v_inst.phone_keys, true) and v_rows = cardinality(v_inst.emails)) then 'approved'
                      when v_ok = v_rows and coalesce(p_phone_keys <@ v_inst.phone_keys, true) then 'approved_subset'
                      else 'partly_unapproved' end;
  end if;
  insert into lab.dataset_imports (owner_id, workspace_id, instance_id, file_name, fingerprint, rows, approved_rows, unknown_rows, matched)
  values (v_uid, p_workspace, v_inst.id, left(p_file_name, 200), p_fingerprint, v_rows, v_ok, v_rows - v_ok, v_matched) returning id into v_id;
  return jsonb_build_object('ok', true, 'import_id', v_id, 'matched', v_matched, 'rows', v_rows, 'approved_rows', v_ok, 'unknown_rows', v_rows - v_ok);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- ---------------------------------------------------------------- approved-data guard (mirror of guard.ts)
create or replace function lab_private.guard_phone_key(p text) returns text
language sql immutable set search_path = '' as $$ select right(regexp_replace(p, '\D', '', 'g'), 9) $$;

create or replace function lab_private.guard_digitise(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  w constant text := '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)';
  s text := p; m text[]; d text;
begin
  for m in select regexp_matches(p, '(\y' || w || '(?:[\s,.-]+' || w || ')+\y)', 'gi') loop
    select string_agg(case lower(x) when 'zero' then '0' when 'oh' then '0' when 'one' then '1' when 'two' then '2' when 'three' then '3'
      when 'four' then '4' when 'five' then '5' when 'six' then '6' when 'seven' then '7' when 'eight' then '8' else '9' end, '' order by ord)
    into d from regexp_split_to_table(m[1], '[\s,.-]+') with ordinality t(x, ord);
    s := replace(s, m[1], d);
  end loop;
  for i in 1..2 loop
    s := regexp_replace(regexp_replace(s, '(\d) ?[oO] ?(?=\d)', '\10', 'g'), '(\d)[lI](?=\d)', '\11', 'g');
  end loop;
  return s;
end $$;

create or replace function lab_private.guard_looks_like_phone(c text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare digits text := regexp_replace(c, '\D', '', 'g'); groups text[]; lead text := left(btrim(c), 1);
begin
  if length(digits) < 9 or length(digits) > 15 then return false; end if;
  if btrim(c) ~ '^\d{4}-\d{2}-\d{2}' then return false; end if;
  groups := array(select g from regexp_split_to_table(regexp_replace(btrim(c), '^\+', ''), '[ ().-]+') g where g <> '');
  if cardinality(groups) > 6 then return false; end if;
  if exists (select 1 from unnest(groups[2:]) g where length(g) < 2) then return false; end if;
  if lead in ('+', '0', '(') then return true; end if;
  return btrim(c) ~ '^1?[ .-]?\d{3}[ .-]?\d{3}[ .-]?\d{4}$';
end $$;

create or replace function lab_private.guard_phone_allowed(c text, p_keys text[]) returns boolean
language sql immutable set search_path = '' as $$
  select right(regexp_replace(c, '\D', '', 'g'), 8) ~ '0000'
      or regexp_replace(c, '\D', '', 'g') ~ '7700900\d{3}$'
      or regexp_replace(c, '\D', '', 'g') ~ '5550[1]\d{2}$'
      or lab_private.guard_phone_key(c) = any (coalesce(p_keys, '{}'));
$$;

-- Returns {blocked, findings:[{kind, rule}], redacted}. Never returns the matched values.
create or replace function lab_private.guard_scan(p_text text, p_phone_keys text[] default '{}') returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  tlds constant text := 'com|net|org|io|co|ng|uk|gh|ke|za|us|info|biz|me|app|dev|ai|edu|gov|xyz|online|site|tech|email|mail|live|ca|de|fr|in|eu|africa|example|test|invalid';
  at_ constant text := '(?:@|\s*[(\[{]\s*at\s*[)\]}]\s*|\s+at\s+)';
  dot constant text := '(?:\.|\s*[(\[{]\s*dot\s*[)\]}]\s*|\s+dot\s+)';
  kw constant text := '(?:whats\s?app|telegram|insta(?:gram)?|ig|snap(?:chat)?|tik\s?tok|twitter|discord|signal|facebook|fb|threads)';
  f jsonb := '[]'; red text := p_text; m text[]; dom text; sp text; r record;
begin
  if p_text is null or length(p_text) < 6 then return jsonb_build_object('blocked', false, 'findings', '[]'::jsonb, 'redacted', p_text); end if;
  -- emails, plain or disguised
  for m in select regexp_matches(p_text, '(([a-z0-9][a-z0-9._%+-]*)' || at_ || '([a-z0-9-]+(?:' || dot || '[a-z0-9-]+)*' || dot || '(?:' || tlds || ')))(?![a-z0-9-])', 'gi') loop
    dom := regexp_replace(regexp_replace(lower(m[3]), dot, '.', 'gi'), '\s+', '', 'g');
    if dom !~ '(^|\.)(example|test|invalid)$' and dom !~ '^example\.(com|net|org)$' then
      f := f || jsonb_build_object('kind', 'email', 'rule', case when position('@' in m[1]) > 0 then 'email' else 'email_disguised' end);
      red := replace(red, m[1], '[email removed]');
    end if;
  end loop;
  -- credentials
  for r in select * from (values
      ('api_key', '(\y(?:sk|pk|rk)_(?:live|test)_[a-z0-9_]{8,})', 'gi'),
      ('aws_key', '(\yAKIA[0-9A-Z]{16}\y)', 'g'),
      ('github_token', '(\ygh[pousr]_[A-Za-z0-9]{20,})', 'g'),
      ('slack_token', '(\yxox[abpr]-[A-Za-z0-9-]{10,})', 'g'),
      ('google_key', '(\yAIza[0-9A-Za-z_-]{30,})', 'g'),
      ('supabase_secret', '(\ysb_secret_[A-Za-z0-9_-]{10,})', 'g'),
      ('jwt', '(\yeyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})', 'g'),
      ('private_key', '(-----BEGIN [A-Z ]*PRIVATE KEY-----)', 'g'),
      ('password', '(\y(?:password|passwd|pwd|passcode)\s*[:=]\s*[^\s,;]{4,})', 'gi'),
      ('secret_assignment', '(\y(?:api[_-]?key|secret|token|client[_-]?secret)\s*[:=]\s*(?!vault://)[A-Za-z0-9_\-./+]{12,})', 'gi')) v(rule, re, fl) loop
    for m in select regexp_matches(p_text, r.re, r.fl) loop
      f := f || jsonb_build_object('kind', 'credential', 'rule', r.rule); red := replace(red, m[1], '[credential removed]');
    end loop;
  end loop;
  -- external messaging and social contacts
  for m in select regexp_matches(p_text, '(\y(?:wa\.me|t\.me|telegram\.me|instagram\.com|facebook\.com|fb\.com|m\.me|tiktok\.com|twitter\.com|x\.com|linkedin\.com/in|snapchat\.com|discord\.gg|discord\.com/users|signal\.me)/[^\s"''<>]+)', 'gi') loop
    f := f || jsonb_build_object('kind', 'social', 'rule', 'social_link'); red := replace(red, m[1], '[social removed]');
  end loop;
  for m in select regexp_matches(p_text, '(\y' || kw || '\y[^@\n]{0,20}@[a-z0-9._]{3,})', 'gi') loop
    f := f || jsonb_build_object('kind', 'social', 'rule', 'social_handle'); red := replace(red, m[1], '[social removed]');
  end loop;
  for m in select regexp_matches(p_text, '(\y(?:whats\s?app|telegram|insta(?:gram)?|ig|snap(?:chat)?|tik\s?tok|discord|signal)\s*[:=-]\s*@?[a-z0-9._]{3,})', 'gi') loop
    f := f || jsonb_build_object('kind', 'social', 'rule', 'social_handle'); red := replace(red, m[1], '[social removed]');
  end loop;
  -- phone numbers, plain or spelled out
  sp := lab_private.guard_digitise(p_text);
  for m in select regexp_matches(sp, '((?:\+|\y)[0-9][0-9 ().-]{7,22}[0-9]\y)', 'g') loop
    continue when not lab_private.guard_looks_like_phone(m[1]) or lab_private.guard_phone_allowed(m[1], p_phone_keys);
    if sp <> p_text and position(m[1] in p_text) = 0 then
      f := f || jsonb_build_object('kind', 'phone', 'rule', 'phone_disguised');
      red := '[message contained a disguised phone number; text withheld]';
    else
      f := f || jsonb_build_object('kind', 'phone', 'rule', 'phone');
      red := replace(red, m[1], '[phone removed]');
    end if;
  end loop;
  return jsonb_build_object('blocked', jsonb_array_length(f) > 0, 'findings', f,
    'redacted', case when length(red) > 600 then left(red, 600) || '…' else red end);
end $$;

-- Walks every string of a jsonb value, skipping ids, timestamps and similar keys (as scanData does).
create or replace function lab_private.guard_data(p_data jsonb, p_phone_keys text[] default '{}', p_key text default '') returns jsonb
language plpgsql immutable set search_path = '' as $$
declare f jsonb := '[]'; red text[] := '{}'; r jsonb; k text; v jsonb;
begin
  case jsonb_typeof(p_data)
    when 'string' then
      if p_key !~* '(^id$|_id$|^ids$|^at$|_at$|date|time$|^seed|hash|fingerprint|^version$|^mime$|^size$|^kind$|^type$|^status$|^ref$)' then
        r := lab_private.guard_scan(p_data #>> '{}', p_phone_keys);
        if (r->>'blocked')::boolean then f := f || (r->'findings'); red := red || (r->>'redacted'); end if;
      end if;
    when 'array' then
      for v in select * from jsonb_array_elements(p_data) loop
        r := lab_private.guard_data(v, p_phone_keys, p_key);
        if (r->>'blocked')::boolean then f := f || (r->'findings'); red := red || (r->>'redacted'); end if;
      end loop;
    when 'object' then
      for k, v in select * from jsonb_each(p_data) loop
        r := lab_private.guard_data(v, p_phone_keys, k);
        if (r->>'blocked')::boolean then f := f || (r->'findings'); red := red || (r->>'redacted'); end if;
      end loop;
    else null;
  end case;
  return jsonb_build_object('blocked', jsonb_array_length(f) > 0, 'findings', f, 'redacted', left(array_to_string(red, ' … '), 600));
end $$;

