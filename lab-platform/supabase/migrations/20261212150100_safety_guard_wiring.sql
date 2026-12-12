-- JOVLIS Lab Phase 1 (part 2): safety events, moderation queue, environment access, guard wired into the write paths. DEV ONLY.
-- ---------------------------------------------------------------- safety events and moderation
create table if not exists lab.safety_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  workspace_id uuid,
  environment text,
  channel text not null,           -- crm_record, csv_import, file_upload, document, internal_email, team_chat, form, api_request, workflow_input, ai_message, activity, spreadsheet
  app text,
  kinds text[] not null,
  rules text[] not null,
  redacted_preview text,           -- the matched values are never stored
  context jsonb not null default '{}',
  status text not null default 'open' check (status in ('open', 'false_positive', 'confirmed', 'dismissed')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default clock_timestamp()
);
alter table lab.safety_events enable row level security;
create index if not exists safety_events_status on lab.safety_events (status, created_at desc);

create or replace function lab_private.guard_explain(p_kinds text[]) returns text
language sql immutable set search_path = '' as $$
  select 'Not saved: this contains ' || string_agg(case k when 'email' then 'a personal or external email address'
       when 'phone' then 'a phone number that is not in the approved dataset' when 'social' then 'an external messaging or social media contact'
       else 'a password, API key or other secret' end, ' and ' order by o)
    || '. In the JOVLIS Lab you may only use the approved fictional business data supplied for your company (emails ending in .example, the dataset''s own phone numbers, or the fictional directory format such as +44 20 0000 0123). Never share personal contact details or real credentials; store secrets as vault references. This was recorded for an administrator to review; a review is not an accusation.'
  from (select k, min(o) o from unnest(p_kinds) with ordinality u(k, o) group by k) x;
$$;

-- Scans data for one user action; on a finding records a safety event and returns the refusal, else null.
create or replace function lab_private.guard_check(p_uid uuid, p_workspace uuid, p_channel text, p_app text, p_data jsonb, p_context jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_keys text[]; r jsonb; v_kinds text[]; v_rules text[]; v_id uuid; v_env text;
begin
  select phone_keys into v_keys from lab.dataset_instances where workspace_id = p_workspace;
  r := lab_private.guard_data(p_data, coalesce(v_keys, '{}'));
  if not (r->>'blocked')::boolean then return null; end if;
  select array_agg(distinct x->>'kind'), array_agg(distinct x->>'rule') into v_kinds, v_rules from jsonb_array_elements(r->'findings') x;
  select environment into v_env from lab.ws_workspaces where id = p_workspace;
  insert into lab.safety_events (user_id, workspace_id, environment, channel, app, kinds, rules, redacted_preview, context)
  values (p_uid, p_workspace, coalesce(v_env, case when p_workspace is null then 'learning' end), left(p_channel, 40), left(p_app, 40), v_kinds, v_rules, r->>'redacted', coalesce(p_context, '{}'))
  returning id into v_id;
  return lab_private.fail('blocked_contact', lab_private.guard_explain(v_kinds), jsonb_build_object('safety_event_id', v_id, 'kinds', to_jsonb(v_kinds)));
end $$;

-- Channel names for workplace records.
create or replace function lab_private.guard_channel(p_app text, p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_app = 'mail' then 'internal_email' when p_app = 'drive' then 'file_upload' when p_app = 'documents' then 'document'
    when p_app in ('chat', 'team_chat') then 'team_chat' when p_app = 'forms' then 'form' when p_app = 'sheets' then 'spreadsheet'
    when p_app = 'crm' and p_kind in ('workflow', 'wf_exec') then 'workflow_input' when p_app = 'crm' then 'crm_record'
    when p_app = 'vault' then 'credential_vault' else coalesce(p_app, 'record') end;
$$;

-- Public check for channels that are not workplace records (AI assistant messages, API console requests, chat drafts).
create or replace function public.lab_guard_check(p_channel text, p_text text, p_workspace uuid default null, p_app text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_r jsonb;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if p_workspace is not null then perform lab_private.ws_check(v_uid, p_workspace); end if;
  v_r := lab_private.guard_check(v_uid, p_workspace, coalesce(p_channel, 'message'), p_app, to_jsonb(left(coalesce(p_text, ''), 20000)), jsonb_build_object('source', 'check'));
  return coalesce(v_r, jsonb_build_object('ok', true));
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

create or replace function public.lab_my_safety_events()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  return jsonb_build_object('ok', true, 'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'channel', e.channel, 'app', e.app, 'kinds', e.kinds,
    'redacted_preview', e.redacted_preview, 'status', e.status, 'created_at', e.created_at) order by e.created_at desc)
    from (select * from lab.safety_events where user_id = v_uid order by created_at desc limit 50) e), '[]'));
end $$;

create or replace function public.lab_admin_safety_queue(p_status text default 'open', p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not lab_private.has_role(v_uid, 'admin') then return lab_private.fail('forbidden', 'Only administrators can do that.'); end if;
  return jsonb_build_object('ok', true,
    'counts', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from lab.safety_events group by status) c),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'user_id', e.user_id, 'email', u.email, 'workspace_id', e.workspace_id,
        'workspace', w.title, 'environment', e.environment, 'channel', e.channel, 'app', e.app, 'kinds', e.kinds, 'rules', e.rules,
        'redacted_preview', e.redacted_preview, 'context', e.context, 'status', e.status, 'review_note', e.review_note, 'reviewed_at', e.reviewed_at,
        'created_at', e.created_at, 'previous_events', (select count(*) from lab.safety_events p where p.user_id = e.user_id and p.created_at < e.created_at))
      order by e.created_at desc)
      from (select * from lab.safety_events where p_status is null or status = p_status order by created_at desc limit least(greatest(p_limit, 1), 500)) e
      left join auth.users u on u.id = e.user_id left join lab.ws_workspaces w on w.id = e.workspace_id), '[]'));
end $$;

create or replace function public.lab_admin_safety_review(p_event uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not lab_private.has_role(v_uid, 'admin') then return lab_private.fail('forbidden', 'Only administrators can do that.'); end if;
  if p_decision not in ('false_positive', 'confirmed', 'dismissed', 'open') then return lab_private.fail('invalid_request', 'Unknown decision.'); end if;
  update lab.safety_events set status = p_decision, reviewed_by = v_uid, reviewed_at = now(), review_note = left(p_note, 1000) where id = p_event;
  if not found then return lab_private.fail('not_found', 'Event not found.'); end if;
  perform lab_private.audit(v_uid, 'safety.review', p_event::text, true, jsonb_build_object('decision', p_decision));
  return jsonb_build_object('ok', true);
end $$;

-- Registry view for administrators.
create or replace function public.lab_admin_datasets()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not lab_private.has_role(v_uid, 'admin') then return lab_private.fail('forbidden', 'Only administrators can do that.'); end if;
  return jsonb_build_object('ok', true, 'datasets', coalesce((select jsonb_agg(jsonb_build_object('key', d.key, 'title', d.title, 'company', d.company,
      'description', d.description, 'version', d.current_version, 'status', d.status, 'programmes', d.programmes, 'min_level', d.min_level,
      'permitted_transformations', d.permitted_transformations, 'approved_by', d.approved_by,
      'versions', (select jsonb_agg(jsonb_build_object('version', v.version, 'generator', v.generator, 'records', v.record_count, 'notes', v.notes)) from lab.dataset_versions v where v.dataset_id = d.id),
      'instances', (select count(*) from lab.dataset_instances i where i.dataset_id = d.id),
      'imports', (select count(*) from lab.dataset_imports x join lab.dataset_instances i on i.id = x.instance_id where i.dataset_id = d.id),
      'unapproved_imports', (select count(*) from lab.dataset_imports x join lab.dataset_instances i on i.id = x.instance_id where i.dataset_id = d.id and x.matched = 'partly_unapproved')) order by d.key)
    from lab.datasets d), '[]'));
end $$;

-- Environments with the caller's access (permissions decided here, not in the browser).
create or replace function public.lab_env_access()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_admin boolean; v_ent boolean;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  v_admin := lab_private.is_admin_view(v_uid);
  v_ent := exists (select 1 from lab_private.entitlements(v_uid));
  return jsonb_build_object('ok', true, 'admin', v_admin, 'environments', (select jsonb_agg(jsonb_build_object('key', e.key, 'name', e.name, 'status', e.status,
      'description', e.description, 'assistance', e.assistance, 'assessment', e.assessment, 'modes', to_jsonb(e.modes),
      'allowed', v_admin or (e.status = 'active' and v_ent),
      'reason', case when v_admin then 'admin' when e.status = 'planned' then 'planned' when not v_ent then 'subscription_inactive' else 'subscription' end) order by e.sort)
    from lab.environments e),
    'scenarios', (select jsonb_object_agg(s.key, lab_private.scenario_allowed(v_uid, s.key)) from lab_registry.scenarios s));
end $$;

-- Creates a scenario workspace in an environment (the trigger re-checks environment and entitlement).
create or replace function public.lab_ws_create_in(p_environment text, p_type text, p_title text, p_programme text default null, p_scenario_key text default null, p_seed text default null, p_parent uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_env lab.environments; r jsonb;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select * into v_env from lab.environments where key = p_environment;
  if not found then return lab_private.fail('invalid_request', 'Unknown environment.'); end if;
  if (p_environment = 'assessment') <> (p_type = 'assessment') then
    return lab_private.fail('environment_refused', 'Assessments run only in the Assessment Centre, and the Assessment Centre runs only assessments.');
  end if;
  perform set_config('lab.create_environment', p_environment, true);
  r := public.lab_ws_create_workspace(p_type, p_title, p_programme, p_scenario_key, p_seed, p_parent);
  if (r->>'ok')::boolean then
    update lab.ws_workspaces set environment = p_environment where id = (r->'workspace'->>'id')::uuid and owner_id = v_uid;
    r := jsonb_set(r, '{workspace,environment}', to_jsonb(p_environment));
  end if;
  return r;
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
    if v_msg in ('scenario_refused', 'environment_refused') then
      return lab_private.fail(v_msg, case when v_msg = 'scenario_refused' then 'Your subscription does not include this scenario''s programme or level.' else coalesce(v_det, 'This environment is not available.') end);
    end if;
    return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- The insert trigger reads the requested environment so planned/assessment rules apply at creation.
create or replace function lab_private.ws_workspace_env_trg() returns trigger
language plpgsql set search_path = '' as $$
begin
  if nullif(current_setting('lab.create_environment', true), '') is not null then new.environment := current_setting('lab.create_environment', true); end if;
  return new;
end $$;
drop trigger if exists ws_workspace_env on lab.ws_workspaces;
create trigger ws_workspace_env before insert on lab.ws_workspaces for each row execute function lab_private.ws_workspace_env_trg();
-- (triggers fire in name order: ws_workspace_env before ws_workspace_guard)

-- ---------------------------------------------------------------- the guard inside the existing write paths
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
  v_block jsonb;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in to save your work.'); end if;
  if jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) > 200 then
    return lab_private.fail('invalid_request', 'Too many changes at once.');
  end if;
  v_ws := lab_private.ws_check(v_uid, p_workspace);
  if v_ws.locked then raise exception using errcode = 'P0001', message = 'workspace_locked', detail = '{}'; end if;
  -- approved-data guard: nothing is written if any record or activity carries unauthorised contact data
  for v_item in select * from jsonb_array_elements(p_records) loop
    continue when not (v_item ? 'data');
    v_block := lab_private.guard_check(v_uid, p_workspace, lab_private.guard_channel(v_item->>'app', v_item->>'kind'), v_item->>'app', v_item->'data',
      jsonb_build_object('kind', v_item->>'kind', 'record', v_item->>'id', 'action', case when v_item ? 'id' then 'update' else 'create' end));
    if v_block is not null then return v_block; end if;
  end loop;
  if jsonb_typeof(p_activity) = 'array' and jsonb_array_length(p_activity) > 0 then
    v_block := lab_private.guard_check(v_uid, p_workspace, 'activity', null,
      (select jsonb_agg(jsonb_build_object('summary', a->'summary', 'payload', a->'payload')) from jsonb_array_elements(p_activity) a), '{}');
    if v_block is not null then return v_block; end if;
  end if;
  for v_item in select * from jsonb_array_elements(p_records) loop
    v_dec := lab_private.app_allowed(v_uid, v_item->>'app');
    if not (v_dec->>'allowed')::boolean then
      raise exception using errcode = 'P0001', message = 'app_refused', detail = (v_dec || jsonb_build_object('app', v_item->>'app'))::text;
    end if;
    v_id := nullif(v_item->>'id', '')::uuid;
    if v_id is not null then
      select * into v_row from lab.ws_records where id = v_id for update;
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

create or replace function public.lab_ws_log(p_activity jsonb, p_workspace uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_block jsonb;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if jsonb_typeof(p_activity) <> 'array' then return lab_private.fail('invalid_request', 'Activity must be a list.'); end if;
  perform lab_private.ws_check(v_uid, p_workspace);
  v_block := lab_private.guard_check(v_uid, p_workspace, 'activity', null,
    (select jsonb_agg(jsonb_build_object('summary', a->'summary', 'payload', a->'payload')) from jsonb_array_elements(p_activity) a), '{}');
  if v_block is not null then return v_block; end if;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, record_id, summary, payload)
  select v_uid, p_workspace, left(a->>'app', 32), a->>'type', nullif(a->>'record_id', '')::uuid, left(a->>'summary', 300), coalesce(a->'payload', '{}'::jsonb)
  from jsonb_array_elements(p_activity) a limit 50;
  return jsonb_build_object('ok', true);
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- Backstop for any other write path (seed bootstrap, restore, branch): unauthorised contact data never lands in a record.
create or replace function lab_private.ws_records_guard_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_keys text[]; r jsonb;
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then return new; end if;
  select phone_keys into v_keys from lab.dataset_instances where workspace_id = new.workspace_id;
  r := lab_private.guard_data(new.data, coalesce(v_keys, '{}'));
  if (r->>'blocked')::boolean then
    raise exception using errcode = 'P0001', message = 'blocked_contact', detail = lab_private.guard_explain(array(select distinct x->>'kind' from jsonb_array_elements(r->'findings') x));
  end if;
  return new;
end $$;
drop trigger if exists ws_records_guard on lab.ws_records;
create trigger ws_records_guard before insert or update of data on lab.ws_records for each row execute function lab_private.ws_records_guard_trg();


-- ---------------------------------------------------------------- refusal messages for the new checks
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
    when 'scenario_refused' then lab_private.fail('scenario_refused', 'Your subscription does not include this scenario''s programme or level.', p_det::jsonb)
    when 'environment_refused' then lab_private.fail('environment_refused', coalesce(p_det, 'This environment is not available.'))
    when 'blocked_contact' then lab_private.fail('blocked_contact', coalesce(p_det, 'Not saved: unauthorised contact data.'))
    else null end;
end $$;

-- ---------------------------------------------------------------- privileges
revoke all on function lab_private.guard_scan(text, text[]) from public, anon, authenticated;
revoke all on function lab_private.guard_data(jsonb, text[], text) from public, anon, authenticated;
revoke all on function lab_private.guard_check(uuid, uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.lab_dataset_register_instance(uuid, uuid, text, text, int, text[], text[]) from public, anon, authenticated;
revoke all on function public.lab_dataset_workspace(uuid, uuid) from public, anon, authenticated;
grant execute on function public.lab_dataset_register_instance(uuid, uuid, text, text, int, text[], text[]) to service_role;
grant execute on function public.lab_dataset_workspace(uuid, uuid) to service_role;
revoke all on function public.lab_guard_check(text, text, uuid, text) from public, anon;
revoke all on function public.lab_my_safety_events() from public, anon;
revoke all on function public.lab_admin_safety_queue(text, int) from public, anon;
revoke all on function public.lab_admin_safety_review(uuid, text, text) from public, anon;
revoke all on function public.lab_admin_datasets() from public, anon;
revoke all on function public.lab_env_access() from public, anon;
revoke all on function public.lab_ws_create_in(text, text, text, text, text, text, uuid) from public, anon;
revoke all on function public.lab_dataset_instance(uuid) from public, anon;
revoke all on function public.lab_dataset_import(uuid, text, text, text[], text[]) from public, anon;
grant execute on function public.lab_guard_check(text, text, uuid, text) to authenticated;
grant execute on function public.lab_my_safety_events() to authenticated;
grant execute on function public.lab_admin_safety_queue(text, int) to authenticated;
grant execute on function public.lab_admin_safety_review(uuid, text, text) to authenticated;
grant execute on function public.lab_admin_datasets() to authenticated;
grant execute on function public.lab_env_access() to authenticated;
grant execute on function public.lab_ws_create_in(text, text, text, text, text, text, uuid) to authenticated;
grant execute on function public.lab_dataset_instance(uuid) to authenticated;
grant execute on function public.lab_dataset_import(uuid, text, text, text[], text[]) to authenticated;
