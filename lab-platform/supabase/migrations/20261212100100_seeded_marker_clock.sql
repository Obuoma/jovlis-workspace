-- The 'seeded' marker uses the wall clock so activity logged earlier in the same transaction is never counted as after the seed.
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


-- Activity is stamped with the wall clock, so events logged in one transaction keep their real order.
alter table lab.ws_activity alter column at set default clock_timestamp();
