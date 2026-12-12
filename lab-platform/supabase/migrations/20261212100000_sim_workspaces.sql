-- JOVLIS Simulation Lab: simulation engine persistence (Section 28 milestone, 12 Dec 2026).
-- Adds workspaces to the shared workplace store so one student can hold several isolated business
-- environments (persistent programme workspace, task workspaces, controlled assessment workspaces and
-- administrator demonstration workspaces), plus snapshots, restoration, branching, per-record change
-- history and stored assessment results. Existing records stay in the programme workspace
-- (workspace_id is null), so nothing a student already did is moved or lost.
--
-- Every function works only on auth.uid()'s own rows. A workspace id that belongs to someone else is
-- treated exactly like one that does not exist.
-- Rollback: rollback/20261212100000_sim_workspaces.down.sql

-- ---------------------------------------------------------------- tables
create table if not exists lab.ws_workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('task', 'assessment', 'demo')),   -- 'programme' is the implicit null workspace
  title text not null check (length(title) between 1 and 120),
  programme text check (programme is null or programme in ('VA','SA','DM','CR','AI')),
  scenario_key text check (scenario_key is null or scenario_key ~ '^[a-z0-9_.-]{2,64}$'),
  seed text check (seed is null or length(seed) <= 64),
  parent_id uuid references lab.ws_workspaces(id) on delete set null,
  source_snapshot_id uuid,
  status text not null default 'active' check (status in ('active', 'submitted', 'archived')),
  locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ws_workspaces_owner on lab.ws_workspaces (owner_id, created_at desc);
alter table lab.ws_workspaces enable row level security;
revoke all on table lab.ws_workspaces from public, anon, authenticated;
create policy ws_workspaces_owner on lab.ws_workspaces for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

alter table lab.ws_records add column if not exists workspace_id uuid references lab.ws_workspaces(id) on delete cascade;
alter table lab.ws_activity add column if not exists workspace_id uuid;
alter table lab.ws_state add column if not exists active_workspace_id uuid references lab.ws_workspaces(id) on delete set null;

-- seed keys are unique per workspace (the programme workspace is the null workspace)
drop index if exists lab.ws_records_seed;
create unique index if not exists ws_records_seed_ws on lab.ws_records (owner_id, coalesce(workspace_id, '00000000-0000-0000-0000-000000000000'::uuid), seed_key) where seed_key is not null;
create index if not exists ws_records_ws on lab.ws_records (owner_id, workspace_id) where deleted_at is null;
create index if not exists ws_activity_ws on lab.ws_activity (owner_id, workspace_id, at desc);

create table if not exists lab.ws_snapshots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid references lab.ws_workspaces(id) on delete cascade,
  label text not null check (length(label) between 1 and 120),
  kind text not null default 'manual' check (kind in ('manual', 'scenario_start', 'assessment_start', 'before_restore', 'auto')),
  records jsonb not null,
  record_count int not null,
  created_at timestamptz not null default now()
);
create index if not exists ws_snapshots_owner on lab.ws_snapshots (owner_id, workspace_id, created_at desc);
alter table lab.ws_snapshots enable row level security;
revoke all on table lab.ws_snapshots from public, anon, authenticated;
create policy ws_snapshots_owner on lab.ws_snapshots for select to authenticated using (owner_id = auth.uid());

-- Change history: the previous version of a record every time its data or deletion state changes.
create table if not exists lab.ws_record_history (
  id bigserial primary key,
  record_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid,
  version int not null,
  data jsonb not null,
  deleted boolean not null,
  changed_at timestamptz not null default now()
);
create index if not exists ws_record_history_rec on lab.ws_record_history (owner_id, record_id, version desc);
alter table lab.ws_record_history enable row level security;
revoke all on table lab.ws_record_history from public, anon, authenticated;
create policy ws_record_history_owner on lab.ws_record_history for select to authenticated using (owner_id = auth.uid());

create or replace function lab_private.ws_history_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.data is distinct from new.data or (old.deleted_at is null) <> (new.deleted_at is null) then
    insert into lab.ws_record_history (record_id, owner_id, workspace_id, version, data, deleted)
    values (old.id, old.owner_id, old.workspace_id, old.version, old.data, old.deleted_at is not null);
  end if;
  return new;
end $$;
drop trigger if exists ws_records_history on lab.ws_records;
create trigger ws_records_history before update on lab.ws_records for each row execute function lab_private.ws_history_trg();

-- Assessment results (scored work in a workspace, with mandatory remediation flags).
create table if not exists lab.ws_assessments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid references lab.ws_workspaces(id) on delete cascade,
  scenario_key text not null check (scenario_key ~ '^[a-z0-9_.-]{2,64}$'),
  mode text not null check (mode in ('guided', 'free', 'workplace', 'assessment')),
  score int not null check (score between 0 and 100),
  passed boolean not null,
  remediation boolean not null default false,
  breakdown jsonb not null default '{}'::jsonb check (pg_column_size(breakdown) <= 60000),
  seed text,
  submitted_at timestamptz not null default now()
);
create index if not exists ws_assessments_owner on lab.ws_assessments (owner_id, submitted_at desc);
alter table lab.ws_assessments enable row level security;
revoke all on table lab.ws_assessments from public, anon, authenticated;
create policy ws_assessments_owner on lab.ws_assessments for select to authenticated using (owner_id = auth.uid());

insert into lab_private.settings (key, value) values
  ('ws_max_workspaces', '30'), ('ws_max_snapshots', '20')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- helpers
-- The workspace the caller may use: null (programme workspace) or one of their own. Raises otherwise.
create or replace function lab_private.ws_check(p_uid uuid, p_ws uuid) returns lab.ws_workspaces
language plpgsql stable security definer set search_path = '' as $$
declare v lab.ws_workspaces;
begin
  if p_ws is null then return null; end if;
  select * into v from lab.ws_workspaces where id = p_ws and owner_id = p_uid;
  if not found then raise exception using errcode = 'P0001', message = 'workspace_not_found', detail = '{}'; end if;
  return v;
end $$;

create or replace function lab_private.ws_info(w lab.ws_workspaces) returns jsonb
language sql stable set search_path = '' as $$
  select case when w.id is null then jsonb_build_object('id', null, 'type', 'programme', 'title', 'Programme workspace', 'locked', false, 'status', 'active')
  else jsonb_build_object('id', w.id, 'type', w.type, 'title', w.title, 'programme', w.programme, 'scenario_key', w.scenario_key,
    'seed', w.seed, 'parent_id', w.parent_id, 'status', w.status, 'locked', w.locked, 'created_at', w.created_at,
    'records', (select count(*) from lab.ws_records r where r.workspace_id = w.id and r.deleted_at is null),
    'snapshots', (select count(*) from lab.ws_snapshots s where s.workspace_id = w.id)) end;
$$;

create or replace function lab_private.ws_err(p_msg text, p_det text) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  return case p_msg
    when 'workspace_not_found' then lab_private.fail('workspace_not_found', 'That workspace does not exist.')
    when 'workspace_locked' then lab_private.fail('workspace_locked', 'This assessment has been submitted, so its workspace is read-only.')
    when 'app_refused' then lab_private.fail(coalesce(p_det::jsonb->>'reason', 'forbidden'), 'This application is not included in your current plan or level.', p_det::jsonb)
    when 'version_conflict' then lab_private.fail('version_conflict', 'This item was changed somewhere else. Reload to see the latest version.', p_det::jsonb)
    when 'storage_limit' then lab_private.fail('storage_limit', 'Your practice workspace is full. Delete some files or reset an exercise.', p_det::jsonb)
    when 'not_found' then lab_private.fail('not_found', 'That item no longer exists.')
    when 'limit' then lab_private.fail('limit', coalesce(p_det, 'Limit reached.'))
    when 'forbidden' then lab_private.fail('forbidden', 'Only administrators can do that.')
    else null end;
end $$;

-- ---------------------------------------------------------------- core RPCs (now workspace-aware)
drop function if exists public.lab_ws_bootstrap(jsonb, int);
create or replace function public.lab_ws_bootstrap(p_seed jsonb default '[]'::jsonb, p_seed_version int default 0, p_workspace uuid default null, p_use_last boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_state lab.ws_state;
  v_apps jsonb;
  v_rec jsonb;
  v_ws lab.ws_workspaces;
  v_wsid uuid := p_workspace;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in to open your workplace.'); end if;
  insert into lab.ws_state (owner_id) values (v_uid) on conflict do nothing;
  select * into v_state from lab.ws_state where owner_id = v_uid for update;
  -- after a new sign-in the client asks for the workspace the student used last
  if p_use_last and v_wsid is null then v_wsid := v_state.active_workspace_id; end if;
  begin
    v_ws := lab_private.ws_check(v_uid, v_wsid);
  exception when sqlstate 'P0001' then
    v_wsid := null; v_ws := null;
  end;
  update lab.ws_state set active_workspace_id = v_wsid, updated_at = now() where owner_id = v_uid;
  select coalesce(jsonb_object_agg(a.key, lab_private.app_allowed(v_uid, a.key)), '{}'::jsonb) into v_apps from lab_registry.workplace_apps a;
  -- the synthetic company is only loaded into the programme workspace; task workspaces are prepared by their scenario
  if v_wsid is null and p_seed_version > v_state.seed_version and jsonb_typeof(p_seed) = 'array' and jsonb_array_length(p_seed) <= 2000 then
    for v_rec in select * from jsonb_array_elements(p_seed) loop
      continue when not coalesce((v_apps->(v_rec->>'app')->>'allowed')::boolean, false);
      insert into lab.ws_records (id, owner_id, app, kind, seed_key, data)
      values (coalesce(nullif(v_rec->>'id', '')::uuid, gen_random_uuid()), v_uid, v_rec->>'app', v_rec->>'kind', v_rec->>'seed_key', coalesce(v_rec->'data', '{}'::jsonb))
      on conflict do nothing;
    end loop;
    update lab.ws_state set seed_version = p_seed_version, scenario_started_at = coalesce(scenario_started_at, now()), updated_at = now()
    where owner_id = v_uid;
    insert into lab.ws_activity (owner_id, app, type, summary, at) values (v_uid, 'workplace', 'workplace.seeded', 'Synthetic company records loaded', clock_timestamp());
  end if;
  return jsonb_build_object('ok', true,
    'workspace', lab_private.ws_info(v_ws),
    'records', coalesce((select jsonb_agg(lab_private.ws_row(r) order by r.created_at) from lab.ws_records r
        where r.owner_id = v_uid and r.workspace_id is not distinct from v_wsid and r.deleted_at is null), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(x order by x.at desc) from (
        select a.id, a.app, a.type, a.record_id, a.summary, a.payload, a.at from lab.ws_activity a
        where a.owner_id = v_uid and a.workspace_id is not distinct from v_wsid order by a.at desc limit 300) x), '[]'::jsonb),
    'apps', v_apps,
    'seed_version', case when v_wsid is null then greatest(v_state.seed_version, p_seed_version) else 0 end,
    'usage', (select jsonb_build_object('records', count(*), 'bytes', coalesce(sum(pg_column_size(data)), 0)) from lab.ws_records where owner_id = v_uid and deleted_at is null),
    'limits', jsonb_build_object('records', lab_private.setting_int('ws_max_records', 5000), 'bytes', lab_private.setting_int('ws_max_bytes', 26214400)));
end $$;

drop function if exists public.lab_ws_save(jsonb, jsonb);
create or replace function public.lab_ws_save(p_records jsonb, p_activity jsonb default '[]'::jsonb, p_workspace uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_row lab.ws_records;
  v_out jsonb := '[]'::jsonb;
  v_dec jsonb;
  v_count int;
  v_bytes bigint;
  v_id uuid;
  v_ws lab.ws_workspaces;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in to save your work.'); end if;
  if jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) > 200 then
    return lab_private.fail('invalid_request', 'Too many changes at once.');
  end if;
  v_ws := lab_private.ws_check(v_uid, p_workspace);
  if v_ws.locked then raise exception using errcode = 'P0001', message = 'workspace_locked', detail = '{}'; end if;
  for v_item in select * from jsonb_array_elements(p_records) loop
    v_dec := lab_private.app_allowed(v_uid, v_item->>'app');
    if not (v_dec->>'allowed')::boolean then
      raise exception using errcode = 'P0001', message = 'app_refused', detail = (v_dec || jsonb_build_object('app', v_item->>'app'))::text;
    end if;
    v_id := nullif(v_item->>'id', '')::uuid;
    if v_id is not null then
      select * into v_row from lab.ws_records where id = v_id for update;
      -- another student's record, or a record of another of my workspaces, does not exist from here
      if found and (v_row.owner_id <> v_uid or v_row.workspace_id is distinct from p_workspace) then
        raise exception using errcode = 'P0001', message = 'not_found', detail = '{}';
      end if;
      if found and (v_row.app <> v_item->>'app' or v_row.kind <> coalesce(v_item->>'kind', v_row.kind)) then
        raise exception using errcode = 'P0001', message = 'not_found', detail = '{}';
      end if;
    else
      v_row := null;
    end if;
    if v_row.id is not null then
      if (v_item ? 'expected_version') and (v_item->>'expected_version')::int <> v_row.version then
        raise exception using errcode = 'P0001', message = 'version_conflict',
          detail = jsonb_build_object('id', v_row.id, 'current_version', v_row.version)::text;
      end if;
      update lab.ws_records set
        data = case when v_item ? 'data' then v_item->'data' else data end,
        deleted_at = case when (v_item->>'deleted')::boolean then now() when v_item ? 'deleted' then null else deleted_at end,
        version = version + 1, updated_at = now()
      where id = v_row.id returning * into v_row;
    else
      insert into lab.ws_records (id, owner_id, workspace_id, app, kind, data)
      values (coalesce(v_id, gen_random_uuid()), v_uid, p_workspace, v_item->>'app', v_item->>'kind', coalesce(v_item->'data', '{}'::jsonb))
      returning * into v_row;
    end if;
    v_out := v_out || lab_private.ws_row(v_row);
  end loop;
  select count(*), coalesce(sum(pg_column_size(data)), 0) into v_count, v_bytes from lab.ws_records where owner_id = v_uid and deleted_at is null;
  if v_count > lab_private.setting_int('ws_max_records', 5000) or v_bytes > lab_private.setting_int('ws_max_bytes', 26214400) then
    raise exception using errcode = 'P0001', message = 'storage_limit', detail = jsonb_build_object('records', v_count, 'bytes', v_bytes)::text;
  end if;
  if jsonb_typeof(p_activity) = 'array' then
    insert into lab.ws_activity (owner_id, workspace_id, app, type, record_id, summary, payload)
    select v_uid, p_workspace, left(a->>'app', 32), a->>'type', nullif(a->>'record_id', '')::uuid, left(a->>'summary', 300), coalesce(a->'payload', '{}'::jsonb)
    from jsonb_array_elements(p_activity) a limit 50;
  end if;
  return jsonb_build_object('ok', true, 'records', v_out);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; v_r jsonb;
  begin
    get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
    v_r := lab_private.ws_err(v_msg, v_det);
    if v_r is not null then return v_r; end if;
    raise;
  end;
end $$;

drop function if exists public.lab_ws_log(jsonb);
create or replace function public.lab_ws_log(p_activity jsonb, p_workspace uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if jsonb_typeof(p_activity) <> 'array' then return lab_private.fail('invalid_request', 'Activity must be a list.'); end if;
  perform lab_private.ws_check(v_uid, p_workspace);
  insert into lab.ws_activity (owner_id, workspace_id, app, type, record_id, summary, payload)
  select v_uid, p_workspace, left(a->>'app', 32), a->>'type', nullif(a->>'record_id', '')::uuid, left(a->>'summary', 300), coalesce(a->'payload', '{}'::jsonb)
  from jsonb_array_elements(p_activity) a limit 50;
  return jsonb_build_object('ok', true);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- Safe reset of one workspace (or one app in it). Nothing is hard-deleted. A reset takes a snapshot first,
-- so a reset by mistake can be undone with lab_ws_restore.
drop function if exists public.lab_ws_reset(text);
create or replace function public.lab_ws_reset(p_app text default null, p_workspace uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_n int; v_ws lab.ws_workspaces; v_snap uuid;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  v_ws := lab_private.ws_check(v_uid, p_workspace);
  if v_ws.locked then raise exception using errcode = 'P0001', message = 'workspace_locked', detail = '{}'; end if;
  insert into lab.ws_snapshots (owner_id, workspace_id, label, kind, records, record_count)
  select v_uid, p_workspace, 'Before reset ' || to_char(now(), 'YYYY-MM-DD HH24:MI'), 'before_restore',
         coalesce(jsonb_agg(lab_private.ws_row(r)), '[]'::jsonb), count(*)
  from lab.ws_records r where r.owner_id = v_uid and r.workspace_id is not distinct from p_workspace and r.deleted_at is null
  returning id into v_snap;
  update lab.ws_records set deleted_at = now(), updated_at = now(),
    seed_key = case when seed_key is null then null else seed_key || ':reset:' || extract(epoch from now())::bigint end
  where owner_id = v_uid and workspace_id is not distinct from p_workspace and deleted_at is null and (p_app is null or app = p_app);
  get diagnostics v_n = row_count;
  if p_workspace is null then
    update lab.ws_state set seed_version = 0, scenario_started_at = null, updated_at = now() where owner_id = v_uid;
  end if;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, summary, payload)
  values (v_uid, p_workspace, coalesce(p_app, 'workplace'), 'workplace.reset', 'Practice workspace reset', jsonb_build_object('records', v_n, 'snapshot_id', v_snap));
  return jsonb_build_object('ok', true, 'records_reset', v_n, 'snapshot_id', v_snap);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- ---------------------------------------------------------------- workspace manager
create or replace function public.lab_ws_workspaces()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  return jsonb_build_object('ok', true,
    'active', (select active_workspace_id from lab.ws_state where owner_id = v_uid),
    'workspaces', jsonb_build_array(lab_private.ws_info(null::lab.ws_workspaces)
        || jsonb_build_object('records', (select count(*) from lab.ws_records r where r.owner_id = v_uid and r.workspace_id is null and r.deleted_at is null),
                              'snapshots', (select count(*) from lab.ws_snapshots s where s.owner_id = v_uid and s.workspace_id is null)))
      || coalesce((select jsonb_agg(lab_private.ws_info(w) order by w.created_at) from lab.ws_workspaces w where w.owner_id = v_uid and w.status <> 'archived'), '[]'::jsonb));
end $$;

create or replace function public.lab_ws_create_workspace(p_type text, p_title text, p_programme text default null, p_scenario_key text default null, p_seed text default null, p_parent uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ws lab.ws_workspaces;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if p_type not in ('task', 'assessment', 'demo') then return lab_private.fail('invalid_request', 'Unknown workspace type.'); end if;
  if p_type = 'demo' and not lab_private.has_role(v_uid, 'admin') then raise exception using errcode = 'P0001', message = 'forbidden', detail = '{}'; end if;
  if p_parent is not null then perform lab_private.ws_check(v_uid, p_parent); end if;
  if (select count(*) from lab.ws_workspaces where owner_id = v_uid and status <> 'archived') >= lab_private.setting_int('ws_max_workspaces', 30) then
    raise exception using errcode = 'P0001', message = 'limit', detail = 'You have reached the maximum number of practice workspaces. Archive one first.';
  end if;
  insert into lab.ws_workspaces (owner_id, type, title, programme, scenario_key, seed, parent_id)
  values (v_uid, p_type, left(coalesce(nullif(trim(p_title), ''), 'Practice workspace'), 120), p_programme, p_scenario_key, p_seed, p_parent)
  returning * into v_ws;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, summary, payload)
  values (v_uid, v_ws.id, 'workplace', 'workspace.created', 'Workspace "' || v_ws.title || '" created', jsonb_build_object('type', p_type, 'scenario', p_scenario_key, 'seed', p_seed));
  return jsonb_build_object('ok', true, 'workspace', lab_private.ws_info(v_ws));
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

create or replace function public.lab_ws_archive_workspace(p_workspace uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ws lab.ws_workspaces;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if p_workspace is null then return lab_private.fail('invalid_request', 'The programme workspace cannot be archived.'); end if;
  v_ws := lab_private.ws_check(v_uid, p_workspace);
  update lab.ws_workspaces set status = 'archived', updated_at = now() where id = v_ws.id;
  update lab.ws_state set active_workspace_id = null where owner_id = v_uid and active_workspace_id = v_ws.id;
  return jsonb_build_object('ok', true);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- ---------------------------------------------------------------- snapshots, restoration, branching
create or replace function public.lab_ws_snapshot(p_workspace uuid default null, p_label text default null, p_kind text default 'manual')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid; v_n int;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  perform lab_private.ws_check(v_uid, p_workspace);
  if p_kind not in ('manual', 'scenario_start', 'assessment_start', 'auto') then p_kind := 'manual'; end if;
  if (select count(*) from lab.ws_snapshots where owner_id = v_uid and workspace_id is not distinct from p_workspace) >= lab_private.setting_int('ws_max_snapshots', 20) then
    raise exception using errcode = 'P0001', message = 'limit', detail = 'This workspace already has the maximum number of snapshots.';
  end if;
  insert into lab.ws_snapshots (owner_id, workspace_id, label, kind, records, record_count)
  select v_uid, p_workspace, left(coalesce(nullif(trim(p_label), ''), 'Snapshot ' || to_char(now(), 'YYYY-MM-DD HH24:MI')), 120), p_kind,
         coalesce(jsonb_agg(lab_private.ws_row(r)), '[]'::jsonb), count(*)
  from lab.ws_records r where r.owner_id = v_uid and r.workspace_id is not distinct from p_workspace and r.deleted_at is null
  returning id, record_count into v_id, v_n;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, summary, payload)
  values (v_uid, p_workspace, 'workplace', 'workspace.snapshot', 'Snapshot taken (' || v_n || ' records)', jsonb_build_object('snapshot_id', v_id, 'kind', p_kind));
  return jsonb_build_object('ok', true, 'snapshot_id', v_id, 'records', v_n);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

create or replace function public.lab_ws_snapshots(p_workspace uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  perform lab_private.ws_check(v_uid, p_workspace);
  return jsonb_build_object('ok', true, 'snapshots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'kind', s.kind, 'records', s.record_count, 'created_at', s.created_at) order by s.created_at desc)
    from lab.ws_snapshots s where s.owner_id = v_uid and s.workspace_id is not distinct from p_workspace), '[]'::jsonb));
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- Restore a workspace to a snapshot of itself. Records created after the snapshot are hidden (not
-- deleted), changed records get their snapshot data back as a new version, so the change history keeps
-- both. The current state is snapshotted first.
create or replace function public.lab_ws_restore(p_snapshot uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_s lab.ws_snapshots; v_ws lab.ws_workspaces; v_rec jsonb; v_n int := 0; v_hidden int;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select * into v_s from lab.ws_snapshots where id = p_snapshot and owner_id = v_uid;
  if not found then return lab_private.fail('not_found', 'That snapshot does not exist.'); end if;
  v_ws := lab_private.ws_check(v_uid, v_s.workspace_id);
  if v_ws.locked then raise exception using errcode = 'P0001', message = 'workspace_locked', detail = '{}'; end if;
  insert into lab.ws_snapshots (owner_id, workspace_id, label, kind, records, record_count)
  select v_uid, v_s.workspace_id, 'Before restoring "' || left(v_s.label, 80) || '"', 'before_restore', coalesce(jsonb_agg(lab_private.ws_row(r)), '[]'::jsonb), count(*)
  from lab.ws_records r where r.owner_id = v_uid and r.workspace_id is not distinct from v_s.workspace_id and r.deleted_at is null;
  update lab.ws_records r set deleted_at = now(), updated_at = now(), version = version + 1
  where r.owner_id = v_uid and r.workspace_id is not distinct from v_s.workspace_id and r.deleted_at is null
    and not exists (select 1 from jsonb_array_elements(v_s.records) x where (x->>'id')::uuid = r.id);
  get diagnostics v_hidden = row_count;
  for v_rec in select * from jsonb_array_elements(v_s.records) loop
    update lab.ws_records set data = v_rec->'data', deleted_at = null, version = version + 1, updated_at = now()
    where id = (v_rec->>'id')::uuid and owner_id = v_uid and workspace_id is not distinct from v_s.workspace_id
      and (data is distinct from v_rec->'data' or deleted_at is not null);
    if not exists (select 1 from lab.ws_records where id = (v_rec->>'id')::uuid) then
      insert into lab.ws_records (id, owner_id, workspace_id, app, kind, seed_key, data)
      values ((v_rec->>'id')::uuid, v_uid, v_s.workspace_id, v_rec->>'app', v_rec->>'kind', v_rec->>'seed_key', v_rec->'data');
    end if;
    v_n := v_n + 1;
  end loop;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, summary, payload)
  values (v_uid, v_s.workspace_id, 'workplace', 'workspace.restored', 'Workspace restored to "' || left(v_s.label, 80) || '"', jsonb_build_object('snapshot_id', v_s.id, 'records', v_n, 'hidden', v_hidden));
  return jsonb_build_object('ok', true, 'records', v_n, 'hidden', v_hidden);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- Branch: a new workspace that starts as a copy of a snapshot. Record ids are new; references between
-- records inside the copy are re-pointed to the new ids.
create or replace function public.lab_ws_branch(p_snapshot uuid, p_title text default null, p_type text default 'task')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_s lab.ws_snapshots; v_new lab.ws_workspaces; v_map jsonb; v_rec jsonb; v_t text; m text; v_n int := 0; v_src lab.ws_workspaces;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select * into v_s from lab.ws_snapshots where id = p_snapshot and owner_id = v_uid;
  if not found then return lab_private.fail('not_found', 'That snapshot does not exist.'); end if;
  if p_type not in ('task', 'assessment') then p_type := 'task'; end if;
  v_src := lab_private.ws_check(v_uid, v_s.workspace_id);
  if (select count(*) from lab.ws_workspaces where owner_id = v_uid and status <> 'archived') >= lab_private.setting_int('ws_max_workspaces', 30) then
    raise exception using errcode = 'P0001', message = 'limit', detail = 'You have reached the maximum number of practice workspaces. Archive one first.';
  end if;
  insert into lab.ws_workspaces (owner_id, type, title, programme, scenario_key, seed, parent_id, source_snapshot_id)
  values (v_uid, p_type, left(coalesce(nullif(trim(p_title), ''), 'Branch of ' || v_s.label), 120), v_src.programme, v_src.scenario_key, v_src.seed, v_src.id, v_s.id)
  returning * into v_new;
  select coalesce(jsonb_object_agg(x->>'id', gen_random_uuid()), '{}'::jsonb) into v_map from jsonb_array_elements(v_s.records) x;
  for v_rec in select * from jsonb_array_elements(v_s.records) loop
    v_t := (v_rec->'data')::text;
    for m in select distinct (regexp_matches(v_t, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g'))[1] loop
      if v_map ? m then v_t := replace(v_t, m, v_map->>m); end if;
    end loop;
    insert into lab.ws_records (id, owner_id, workspace_id, app, kind, seed_key, data)
    values ((v_map->>(v_rec->>'id'))::uuid, v_uid, v_new.id, v_rec->>'app', v_rec->>'kind', v_rec->>'seed_key', v_t::jsonb);
    v_n := v_n + 1;
  end loop;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, summary, payload)
  values (v_uid, v_new.id, 'workplace', 'workspace.branched', 'Branched from "' || left(v_s.label, 80) || '"', jsonb_build_object('snapshot_id', v_s.id, 'records', v_n));
  return jsonb_build_object('ok', true, 'workspace', lab_private.ws_info(v_new), 'records', v_n);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

create or replace function public.lab_ws_history(p_record uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  return jsonb_build_object('ok', true, 'history', coalesce((select jsonb_agg(jsonb_build_object('version', h.version, 'data', h.data, 'deleted', h.deleted, 'changed_at', h.changed_at) order by h.version desc)
    from (select * from lab.ws_record_history where owner_id = v_uid and record_id = p_record order by version desc limit 50) h), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- assessment results
-- Stores a scored submission. For an assessment workspace the workspace is locked afterwards.
create or replace function public.lab_ws_submit(p_workspace uuid, p_scenario text, p_mode text, p_score int, p_passed boolean, p_remediation boolean, p_breakdown jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ws lab.ws_workspaces; v_id uuid;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  v_ws := lab_private.ws_check(v_uid, p_workspace);
  if v_ws.locked then raise exception using errcode = 'P0001', message = 'workspace_locked', detail = '{}'; end if;
  if p_mode not in ('guided', 'free', 'workplace', 'assessment') then p_mode := 'free'; end if;
  insert into lab.ws_assessments (owner_id, workspace_id, scenario_key, mode, score, passed, remediation, breakdown, seed)
  values (v_uid, p_workspace, p_scenario, p_mode, greatest(0, least(100, p_score)), p_passed, p_remediation, coalesce(p_breakdown, '{}'::jsonb), v_ws.seed)
  returning id into v_id;
  if v_ws.type = 'assessment' then
    update lab.ws_workspaces set locked = true, status = 'submitted', updated_at = now() where id = v_ws.id;
  end if;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, summary, payload)
  values (v_uid, p_workspace, 'workplace', 'assessment.submitted', 'Scenario assessed: ' || greatest(0, least(100, p_score)) || '/100', jsonb_build_object('assessment_id', v_id, 'remediation', p_remediation));
  return jsonb_build_object('ok', true, 'assessment_id', v_id, 'locked', v_ws.type = 'assessment');
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

create or replace function public.lab_ws_assessments(p_workspace uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  return jsonb_build_object('ok', true, 'assessments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'workspace_id', a.workspace_id, 'scenario_key', a.scenario_key, 'mode', a.mode,
      'score', a.score, 'passed', a.passed, 'remediation', a.remediation, 'breakdown', a.breakdown, 'submitted_at', a.submitted_at) order by a.submitted_at desc)
    from lab.ws_assessments a where a.owner_id = v_uid and (p_workspace is null or a.workspace_id = p_workspace)), '[]'::jsonb));
end $$;

-- Administrator review: recent submissions and workspaces across students, and one workspace's event history.
create or replace function public.lab_admin_ws_review(p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not lab_private.has_role(v_uid, 'admin') then return lab_private.fail('forbidden', 'Only administrators can review submissions.'); end if;
  return jsonb_build_object('ok', true,
    'assessments', coalesce((select jsonb_agg(x) from (select a.id, a.owner_id, a.workspace_id, a.scenario_key, a.mode, a.score, a.passed, a.remediation, a.seed, a.submitted_at
        from lab.ws_assessments a order by a.submitted_at desc limit least(greatest(p_limit, 1), 200)) x), '[]'::jsonb),
    'workspaces', coalesce((select jsonb_agg(x) from (select w.id, w.owner_id, w.type, w.title, w.scenario_key, w.seed, w.status, w.locked, w.created_at
        from lab.ws_workspaces w order by w.created_at desc limit least(greatest(p_limit, 1), 200)) x), '[]'::jsonb));
end $$;

create or replace function public.lab_admin_ws_events(p_workspace uuid, p_limit int default 200)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not lab_private.has_role(v_uid, 'admin') then return lab_private.fail('forbidden', 'Only administrators can inspect event histories.'); end if;
  return jsonb_build_object('ok', true, 'events', coalesce((select jsonb_agg(x order by x.at desc) from (select a.id, a.app, a.type, a.record_id, a.summary, a.payload, a.at
    from lab.ws_activity a where a.workspace_id = p_workspace order by a.at desc limit least(greatest(p_limit, 1), 1000)) x), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- privileges
revoke all on function lab_private.ws_check(uuid, uuid) from public, anon, authenticated;
revoke all on function lab_private.ws_info(lab.ws_workspaces) from public, anon, authenticated;
revoke all on function lab_private.ws_err(text, text) from public, anon, authenticated;
revoke all on function lab_private.ws_history_trg() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'public.lab_ws_bootstrap(jsonb,int,uuid,boolean)', 'public.lab_ws_save(jsonb,jsonb,uuid)', 'public.lab_ws_log(jsonb,uuid)',
    'public.lab_ws_reset(text,uuid)', 'public.lab_ws_workspaces()', 'public.lab_ws_create_workspace(text,text,text,text,text,uuid)',
    'public.lab_ws_archive_workspace(uuid)', 'public.lab_ws_snapshot(uuid,text,text)', 'public.lab_ws_snapshots(uuid)',
    'public.lab_ws_restore(uuid)', 'public.lab_ws_branch(uuid,text,text)', 'public.lab_ws_history(uuid)',
    'public.lab_ws_submit(uuid,text,text,int,boolean,boolean,jsonb)', 'public.lab_ws_assessments(uuid)',
    'public.lab_admin_ws_review(int)', 'public.lab_admin_ws_events(uuid,int)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
