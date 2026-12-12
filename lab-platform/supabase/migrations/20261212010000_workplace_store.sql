-- JOVLIS Simulation Lab: persistent workplace store (Milestone 1, 12 Dec 2026).
-- One private record store per student shared by every workplace application (CRM, Mail, Calendar,
-- Documents, Drive, Projects, ...), plus an append-only activity log used as practical evidence.
-- Access only through SECURITY DEFINER RPCs; the tables themselves are closed to anon/authenticated.
-- Every RPC works on auth.uid()'s own rows: a student can never read or change another student's data.
-- Rollback: rollback/20261212010000_workplace_store.down.sql

create table if not exists lab_registry.workplace_apps (
  key text primary key,                -- e.g. 'mail'
  name text not null,
  programmes text[] not null,          -- programme codes whose workspaces include this app
  min_level int not null default 1 check (min_level between 1 and 5),
  implemented boolean not null default false
);
alter table lab_registry.workplace_apps enable row level security;
revoke all on table lab_registry.workplace_apps from public, anon, authenticated;

insert into lab_registry.workplace_apps (key, name, programmes, min_level, implemented) values
  ('crm',       'JOVLIS CRM',       array['VA','SA','DM','CR','AI'], 1, true),
  ('mail',      'JOVLIS Mail',      array['VA','SA','DM','CR','AI'], 1, true),
  ('calendar',  'JOVLIS Calendar',  array['VA','SA','DM','CR','AI'], 1, true),
  ('documents', 'JOVLIS Documents', array['VA','SA','DM','CR','AI'], 1, true),
  ('drive',     'JOVLIS Drive',     array['VA','SA','DM','CR','AI'], 1, true),
  ('projects',  'JOVLIS Projects',  array['VA','SA','DM','CR','AI'], 1, true),
  ('sheets',    'JOVLIS Sheets',    array['VA','SA','DM','CR','AI'], 1, false),
  ('chat',      'JOVLIS Team Chat', array['VA','SA','DM','CR','AI'], 1, false),
  ('forms',     'JOVLIS Forms',     array['VA','DM','CR','AI'], 1, false),
  ('helpdesk',  'JOVLIS Helpdesk',  array['VA','CR'], 1, false),
  ('workplace', 'Workplace',        array['VA','SA','DM','CR','AI'], 1, true)
on conflict (key) do update set name = excluded.name, programmes = excluded.programmes, min_level = excluded.min_level, implemented = excluded.implemented;

create table if not exists lab.ws_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  app text not null references lab_registry.workplace_apps(key),
  kind text not null check (kind ~ '^[a-z_]{2,32}$'),
  seed_key text,                                 -- set on records that came from the synthetic company
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 1200000),
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists ws_records_seed on lab.ws_records (owner_id, seed_key) where seed_key is not null;
create index if not exists ws_records_owner on lab.ws_records (owner_id, kind) where deleted_at is null;
alter table lab.ws_records enable row level security;
revoke all on table lab.ws_records from public, anon, authenticated;
-- Defence in depth: even if a grant is added by mistake, rows stay private to their owner.
create policy ws_records_owner on lab.ws_records for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create table if not exists lab.ws_activity (
  id bigserial primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  app text not null,
  type text not null check (type ~ '^[a-z_]+\.[a-z_.]+$'),
  record_id uuid,
  summary text check (length(summary) <= 300),
  payload jsonb not null default '{}'::jsonb check (pg_column_size(payload) <= 8000),
  at timestamptz not null default now()
);
create index if not exists ws_activity_owner on lab.ws_activity (owner_id, at desc);
alter table lab.ws_activity enable row level security;
revoke all on table lab.ws_activity from public, anon, authenticated;
create policy ws_activity_owner on lab.ws_activity for select to authenticated using (owner_id = auth.uid());

create table if not exists lab.ws_state (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  seed_version int not null default 0,
  scenario_started_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table lab.ws_state enable row level security;
revoke all on table lab.ws_state from public, anon, authenticated;

insert into lab_private.settings (key, value) values ('ws_max_records', '5000'), ('ws_max_bytes', '26214400')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- access
-- May this user use this workplace application? Administrators (outside Student Experience preview)
-- may use everything; everyone else needs an entitlement to a programme that includes the app at a
-- high enough level. Unimplemented apps are refused for students.
create or replace function lab_private.app_allowed(p_uid uuid, p_app text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_app lab_registry.workplace_apps;
  v_student_preview boolean := exists (select 1 from lab_private.preview(p_uid) where mode = 'student');
begin
  if p_uid is null then return jsonb_build_object('allowed', false, 'reason', 'not_signed_in'); end if;
  select * into v_app from lab_registry.workplace_apps where key = p_app;
  if not found then return jsonb_build_object('allowed', false, 'reason', 'unknown_app'); end if;
  if lab_private.has_role(p_uid, 'admin') and not v_student_preview then
    return jsonb_build_object('allowed', true, 'unlocked_by', 'admin');
  end if;
  if not v_app.implemented then return jsonb_build_object('allowed', false, 'reason', 'not_available'); end if;
  if exists (select 1 from lab_private.entitlements(p_uid) e
             where e.programme_code = any (v_app.programmes) and e.max_level >= v_app.min_level) then
    return jsonb_build_object('allowed', true, 'unlocked_by', 'subscription');
  end if;
  if not exists (select 1 from lab_private.entitlements(p_uid)) then
    return jsonb_build_object('allowed', false, 'reason', 'subscription_inactive');
  end if;
  return jsonb_build_object('allowed', false, 'reason', 'not_enrolled');
end $$;

create or replace function lab_private.ws_row(r lab.ws_records) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'app', r.app, 'kind', r.kind, 'seed_key', r.seed_key, 'data', r.data,
    'version', r.version, 'created_at', r.created_at, 'updated_at', r.updated_at, 'deleted', r.deleted_at is not null);
$$;

-- ---------------------------------------------------------------- RPCs
-- Load the caller's workplace. When p_seed_version is newer than what the caller has, the synthetic
-- company records in p_seed are added (existing records with the same seed key are left as they are).
create or replace function public.lab_ws_bootstrap(p_seed jsonb default '[]'::jsonb, p_seed_version int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_state lab.ws_state;
  v_apps jsonb;
  v_rec jsonb;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in to open your workplace.'); end if;
  insert into lab.ws_state (owner_id) values (v_uid) on conflict do nothing;
  select * into v_state from lab.ws_state where owner_id = v_uid for update;
  select coalesce(jsonb_object_agg(a.key, lab_private.app_allowed(v_uid, a.key)), '{}'::jsonb) into v_apps from lab_registry.workplace_apps a;
  if p_seed_version > v_state.seed_version and jsonb_typeof(p_seed) = 'array' and jsonb_array_length(p_seed) <= 2000 then
    for v_rec in select * from jsonb_array_elements(p_seed) loop
      continue when not coalesce((v_apps->(v_rec->>'app')->>'allowed')::boolean, false);
      -- the client chooses seed ids so seed records can refer to each other; ids are random v4 UUIDs
      insert into lab.ws_records (id, owner_id, app, kind, seed_key, data)
      values (coalesce(nullif(v_rec->>'id', '')::uuid, gen_random_uuid()), v_uid, v_rec->>'app', v_rec->>'kind', v_rec->>'seed_key', coalesce(v_rec->'data', '{}'::jsonb))
      on conflict do nothing;
    end loop;
    update lab.ws_state set seed_version = p_seed_version, scenario_started_at = coalesce(scenario_started_at, now()), updated_at = now()
    where owner_id = v_uid;
    insert into lab.ws_activity (owner_id, app, type, summary) values (v_uid, 'workplace', 'workplace.seeded', 'Synthetic company records loaded');
  end if;
  return jsonb_build_object('ok', true,
    'records', coalesce((select jsonb_agg(lab_private.ws_row(r) order by r.created_at) from lab.ws_records r where r.owner_id = v_uid and r.deleted_at is null), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(x order by x.at desc) from (
        select a.id, a.app, a.type, a.record_id, a.summary, a.payload, a.at from lab.ws_activity a where a.owner_id = v_uid order by a.at desc limit 200) x), '[]'::jsonb),
    'apps', v_apps,
    'seed_version', greatest(v_state.seed_version, p_seed_version),
    'usage', (select jsonb_build_object('records', count(*), 'bytes', coalesce(sum(pg_column_size(data)), 0)) from lab.ws_records where owner_id = v_uid and deleted_at is null),
    'limits', jsonb_build_object('records', lab_private.setting_int('ws_max_records', 5000), 'bytes', lab_private.setting_int('ws_max_bytes', 26214400)));
end $$;

-- Save several records at once (one action may touch several apps, e.g. scheduling a meeting creates
-- an event, an agenda and tasks). Each item: {id?, app, kind, data, expected_version?, deleted?}.
-- All-or-nothing: if any item is refused, nothing is saved.
create or replace function public.lab_ws_save(p_records jsonb, p_activity jsonb default '[]'::jsonb)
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
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in to save your work.'); end if;
  if jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) > 200 then
    return lab_private.fail('invalid_request', 'Too many changes at once.');
  end if;
  for v_item in select * from jsonb_array_elements(p_records) loop
    v_dec := lab_private.app_allowed(v_uid, v_item->>'app');
    if not (v_dec->>'allowed')::boolean then
      raise exception using errcode = 'P0001', message = 'app_refused', detail = (v_dec || jsonb_build_object('app', v_item->>'app'))::text;
    end if;
    v_id := nullif(v_item->>'id', '')::uuid;
    if v_id is not null then
      select * into v_row from lab.ws_records where id = v_id for update;
      if found and v_row.owner_id <> v_uid then
        raise exception using errcode = 'P0001', message = 'not_found', detail = '{}';
      end if;
      -- a record keeps its app and kind: the permission checked above must be the record's own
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
      insert into lab.ws_records (id, owner_id, app, kind, data)
      values (coalesce(v_id, gen_random_uuid()), v_uid, v_item->>'app', v_item->>'kind', coalesce(v_item->'data', '{}'::jsonb))
      returning * into v_row;
    end if;
    v_out := v_out || lab_private.ws_row(v_row);
  end loop;
  select count(*), coalesce(sum(pg_column_size(data)), 0) into v_count, v_bytes from lab.ws_records where owner_id = v_uid and deleted_at is null;
  if v_count > lab_private.setting_int('ws_max_records', 5000) or v_bytes > lab_private.setting_int('ws_max_bytes', 26214400) then
    raise exception using errcode = 'P0001', message = 'storage_limit', detail = jsonb_build_object('records', v_count, 'bytes', v_bytes)::text;
  end if;
  if jsonb_typeof(p_activity) = 'array' then
    insert into lab.ws_activity (owner_id, app, type, record_id, summary, payload)
    select v_uid, left(a->>'app', 32), a->>'type', nullif(a->>'record_id', '')::uuid, left(a->>'summary', 300), coalesce(a->'payload', '{}'::jsonb)
    from jsonb_array_elements(p_activity) a limit 50;
  end if;
  return jsonb_build_object('ok', true, 'records', v_out);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text;
  begin
    get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
    if v_msg = 'app_refused' then
      return lab_private.fail(coalesce(v_det::jsonb->>'reason', 'forbidden'), 'This application is not included in your current plan or level.', v_det::jsonb);
    elsif v_msg = 'version_conflict' then
      return lab_private.fail('version_conflict', 'This item was changed somewhere else. Reload to see the latest version.', v_det::jsonb);
    elsif v_msg = 'storage_limit' then
      return lab_private.fail('storage_limit', 'Your practice workspace is full. Delete some files or reset an exercise.', v_det::jsonb);
    elsif v_msg = 'not_found' then
      return lab_private.fail('not_found', 'That item no longer exists.');
    end if;
    raise;
  end;
end $$;

create or replace function public.lab_ws_log(p_activity jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if jsonb_typeof(p_activity) <> 'array' then return lab_private.fail('invalid_request', 'Activity must be a list.'); end if;
  insert into lab.ws_activity (owner_id, app, type, record_id, summary, payload)
  select v_uid, left(a->>'app', 32), a->>'type', nullif(a->>'record_id', '')::uuid, left(a->>'summary', 300), coalesce(a->'payload', '{}'::jsonb)
  from jsonb_array_elements(p_activity) a limit 50;
  return jsonb_build_object('ok', true);
end $$;

-- Safe reset: hides the caller's records for one app (or all apps) and lets the synthetic company be
-- loaded again on the next bootstrap. Nothing is hard-deleted, so a reset can be investigated later.
create or replace function public.lab_ws_reset(p_app text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_n int;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  update lab.ws_records set deleted_at = now(), updated_at = now(),
    seed_key = case when seed_key is null then null else seed_key || ':reset:' || extract(epoch from now())::bigint end
  where owner_id = v_uid and deleted_at is null and (p_app is null or app = p_app);
  get diagnostics v_n = row_count;
  update lab.ws_state set seed_version = 0, scenario_started_at = null, updated_at = now() where owner_id = v_uid;
  insert into lab.ws_activity (owner_id, app, type, summary, payload)
  values (v_uid, coalesce(p_app, 'workplace'), 'workplace.reset', 'Practice workspace reset', jsonb_build_object('records', v_n));
  return jsonb_build_object('ok', true, 'records_reset', v_n);
end $$;

-- Server-side check of the executive meeting scenario (section 17). Reads only the caller's records.
create or replace function public.lab_ws_scenario_check(p_scenario text default 'va.exec_meeting')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_req lab.ws_records; v_proj lab.ws_records; v_folder lab.ws_records;
  v_win jsonb; v_meeting lab.ws_records; v_daniel text; v_amara text;
  c_viewed boolean; c_meeting boolean := false; c_conflict_free boolean := false; c_agenda boolean := false;
  c_drive boolean := false; c_confirm boolean := false; c_tasks int := 0;
  v_tz text;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if p_scenario <> 'va.exec_meeting' then return lab_private.fail('not_found', 'Unknown scenario.'); end if;
  select * into v_req from lab.ws_records where owner_id = v_uid and seed_key = 'va.mail.request' and deleted_at is null;
  select * into v_proj from lab.ws_records where owner_id = v_uid and seed_key = 'va.project.northwind' and deleted_at is null;
  select * into v_folder from lab.ws_records where owner_id = v_uid and seed_key = 'va.folder.meetings' and deleted_at is null;
  if v_req.id is null then return jsonb_build_object('ok', true, 'started', false, 'checks', '[]'::jsonb); end if;
  v_win := v_req.data->'scenario';
  v_tz := coalesce(v_win->>'tz', 'Africa/Lagos');
  v_daniel := lower(v_win->>'guest_email'); v_amara := lower(v_win->>'exec_email');

  -- only count calendar checks made since the scenario was (re)started
  c_viewed := exists (select 1 from lab.ws_activity where owner_id = v_uid and type = 'calendar.viewed'
    and at >= coalesce((select max(at) from lab.ws_activity where owner_id = v_uid and type = 'workplace.seeded'), '-infinity'));

  -- the meeting: an event linked to the request email, with the guest, of the right length, in the window
  select e.* into v_meeting from lab.ws_records e
  where e.owner_id = v_uid and e.kind = 'event' and e.deleted_at is null and e.seed_key is null
    and e.data->>'source_record' = v_req.id::text
  order by e.updated_at desc limit 1;
  if v_meeting.id is not null then
    c_meeting := exists (select 1 from jsonb_array_elements_text(coalesce(v_meeting.data->'attendees', '[]')) x where lower(x) = v_daniel)
      and extract(epoch from ((v_meeting.data->>'end')::timestamptz - (v_meeting.data->>'start')::timestamptz)) / 60 = (v_win->>'minutes')::int
      and ((v_meeting.data->>'start')::timestamptz at time zone v_tz)::date::text in (select jsonb_array_elements_text(v_win->'dates'))
      and ((v_meeting.data->>'start')::timestamptz at time zone v_tz)::time >= (v_win->>'from')::time
      and ((v_meeting.data->>'end')::timestamptz at time zone v_tz)::time <= (v_win->>'to')::time;
    c_conflict_free := not exists (
      select 1 from lab.ws_records o
      where o.owner_id = v_uid and o.kind = 'event' and o.deleted_at is null and o.id <> v_meeting.id
        and coalesce((o.data->>'busy')::boolean, true)
        and (o.data->>'start')::timestamptz < (v_meeting.data->>'end')::timestamptz
        and (o.data->>'end')::timestamptz > (v_meeting.data->>'start')::timestamptz);
    select exists (select 1 from lab.ws_records d where d.owner_id = v_uid and d.kind = 'doc' and d.deleted_at is null
                     and d.data->>'event_id' = v_meeting.id::text and length(coalesce(d.data->>'text', '')) >= 80),
           exists (select 1 from lab.ws_records d where d.owner_id = v_uid and d.kind = 'doc' and d.deleted_at is null
                     and d.data->>'event_id' = v_meeting.id::text and d.data->>'folder_id' = v_folder.id::text)
      into c_agenda, c_drive;
    c_confirm := exists (select 1 from lab.ws_records m where m.owner_id = v_uid and m.kind = 'email' and m.deleted_at is null
      and m.data->>'folder' = 'sent' and m.data->>'thread_id' = coalesce(v_req.data->>'thread_id', v_req.id::text)
      and exists (select 1 from jsonb_array_elements_text(coalesce(m.data->'to','[]') || coalesce(m.data->'cc','[]')) x where lower(x) = v_daniel)
      and exists (select 1 from jsonb_array_elements_text(coalesce(m.data->'to','[]') || coalesce(m.data->'cc','[]')) x where lower(x) = v_amara));
    select count(*) into c_tasks from lab.ws_records t where t.owner_id = v_uid and t.kind = 'task' and t.deleted_at is null and t.seed_key is null
      and t.data->>'project_id' = v_proj.id::text and coalesce(t.data->>'due', '') <> '';
  end if;
  return jsonb_build_object('ok', true, 'started', true, 'meeting_id', v_meeting.id, 'checks', jsonb_build_array(
    jsonb_build_object('key', 'calendar', 'label', 'Checked the calendar before scheduling', 'passed', c_viewed),
    jsonb_build_object('key', 'meeting', 'label', 'Meeting scheduled from the request: right guest, length and time window', 'passed', c_meeting),
    jsonb_build_object('key', 'conflict', 'label', 'No clash with anything else in the calendar', 'passed', c_meeting and c_conflict_free),
    jsonb_build_object('key', 'agenda', 'label', 'Agenda document created for the meeting', 'passed', c_agenda),
    jsonb_build_object('key', 'drive', 'label', 'Agenda saved in Drive under Meetings', 'passed', c_drive),
    jsonb_build_object('key', 'confirm', 'label', 'Confirmation sent to the executive and the guest in the same thread', 'passed', c_confirm),
    jsonb_build_object('key', 'tasks', 'label', 'At least two dated follow-up tasks on the Northwind project', 'passed', c_tasks >= 2, 'observed', c_tasks)));
end $$;

revoke all on function lab_private.app_allowed(uuid, text) from public, anon, authenticated;
revoke all on function lab_private.ws_row(lab.ws_records) from public, anon, authenticated;
revoke all on function public.lab_ws_bootstrap(jsonb, int) from public, anon;
revoke all on function public.lab_ws_save(jsonb, jsonb) from public, anon;
revoke all on function public.lab_ws_log(jsonb) from public, anon;
revoke all on function public.lab_ws_reset(text) from public, anon;
revoke all on function public.lab_ws_scenario_check(text) from public, anon;
grant execute on function public.lab_ws_bootstrap(jsonb, int) to authenticated;
grant execute on function public.lab_ws_save(jsonb, jsonb) to authenticated;
grant execute on function public.lab_ws_log(jsonb) to authenticated;
grant execute on function public.lab_ws_reset(text) to authenticated;
grant execute on function public.lab_ws_scenario_check(text) to authenticated;
