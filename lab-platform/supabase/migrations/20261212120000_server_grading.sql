-- Server-authoritative grading for simulation scenarios (BUG-08).
--
-- Before: the browser calculated the score and lab_ws_submit stored whatever number it was sent.
-- After:  formal (Assessment-mode) results can only be written by the Edge Function `lab-grade`, which
--         reads the student's saved records itself (lab_grade_load), grades them with the shared grading
--         code, regenerates the hidden scenario data from the stored seed, and records the result
--         (lab_grade_record). Both functions are service-role only. lab_ws_submit keeps working for
--         practice modes, and those rows are labelled graded_by = 'client' so they can never count as
--         formal evidence.
--
-- Competencies and certificates: nothing in this migration awards them. Any future award must read
-- lab_formal_results (server-graded, assessment mode, passed, no integrity problem) and never a
-- client-graded row. lab_private.formal_evidence_ok() is the single check to use.

alter table lab.ws_assessments add column if not exists graded_by text not null default 'client' check (graded_by in ('client', 'server'));
alter table lab.ws_assessments add column if not exists client_score int check (client_score is null or client_score between 0 and 100);
alter table lab.ws_assessments add column if not exists grader text;
alter table lab.ws_assessments add column if not exists integrity jsonb;
alter table lab.ws_assessments add column if not exists run_id uuid;

-- ---------------------------------------------------------------- practice submissions (browser score)
create or replace function public.lab_ws_submit(p_workspace uuid, p_scenario text, p_mode text, p_score int, p_passed boolean, p_remediation boolean, p_breakdown jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ws lab.ws_workspaces; v_id uuid;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  v_ws := lab_private.ws_check(v_uid, p_workspace);
  if v_ws.locked then raise exception using errcode = 'P0001', message = 'workspace_locked', detail = '{}'; end if;
  if p_mode not in ('guided', 'free', 'workplace', 'assessment') then p_mode := 'free'; end if;
  -- formal grades come only from the server grader
  if p_mode = 'assessment' or v_ws.type = 'assessment' then
    return lab_private.fail('server_grading_required', 'Assessments are graded on the server. Use Submit assessment.');
  end if;
  insert into lab.ws_assessments (owner_id, workspace_id, scenario_key, mode, score, passed, remediation, breakdown, seed, graded_by, client_score)
  values (v_uid, p_workspace, p_scenario, p_mode, greatest(0, least(100, p_score)), p_passed, p_remediation, coalesce(p_breakdown, '{}'::jsonb), v_ws.seed, 'client', greatest(0, least(100, p_score)))
  returning id into v_id;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, summary, payload)
  values (v_uid, p_workspace, 'workplace', 'assessment.practice_recorded', 'Practice result recorded: ' || greatest(0, least(100, p_score)) || '/100 (browser-calculated)', jsonb_build_object('assessment_id', v_id));
  return jsonb_build_object('ok', true, 'assessment_id', v_id, 'locked', false, 'graded_by', 'client');
exception when sqlstate 'P0001' then
  declare v_msg text; v_det text; begin get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail; return coalesce(lab_private.ws_err(v_msg, v_det), lab_private.fail('server', v_msg)); end;
end $$;

-- ---------------------------------------------------------------- grader I/O (service role only)
create or replace function public.lab_grade_load(p_user uuid, p_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_ws lab.ws_workspaces;
begin
  if p_workspace is not null then
    select * into v_ws from lab.ws_workspaces where id = p_workspace and owner_id = p_user;
    if v_ws.id is null then return lab_private.fail('workspace_forbidden', 'This workspace is not yours.'); end if;
  end if;
  return jsonb_build_object('ok', true,
    'workspace', case when v_ws.id is null then jsonb_build_object('id', null, 'type', 'programme', 'seed', null, 'scenario_key', null, 'locked', false)
                 else jsonb_build_object('id', v_ws.id, 'type', v_ws.type, 'seed', v_ws.seed, 'scenario_key', v_ws.scenario_key, 'locked', v_ws.locked) end,
    'records', coalesce((select jsonb_agg(lab_private.ws_row(r) order by r.created_at) from lab.ws_records r
        where r.owner_id = p_user and r.workspace_id is not distinct from p_workspace and r.deleted_at is null), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(x order by x.at desc) from (
        select a.id, a.app, a.type, a.record_id, a.summary, a.payload, a.at from lab.ws_activity a
        where a.owner_id = p_user and a.workspace_id is not distinct from p_workspace order by a.at desc limit 5000) x), '[]'::jsonb),
    'now', clock_timestamp());
end $$;

create or replace function public.lab_grade_record(p_user uuid, p_workspace uuid, p_scenario text, p_mode text, p_run uuid,
  p_score int, p_passed boolean, p_remediation boolean, p_breakdown jsonb, p_client_score int, p_grader text, p_integrity jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ws lab.ws_workspaces; v_id uuid; v_locked boolean := false; v_ok boolean;
begin
  if p_workspace is not null then
    select * into v_ws from lab.ws_workspaces where id = p_workspace and owner_id = p_user for update;
    if v_ws.id is null then return lab_private.fail('workspace_forbidden', 'This workspace is not yours.'); end if;
    if v_ws.locked then return lab_private.fail('workspace_locked', 'This assessment has already been submitted.'); end if;
  end if;
  if p_mode not in ('guided', 'free', 'workplace', 'assessment') then p_mode := 'free'; end if;
  v_ok := coalesce(jsonb_array_length(p_integrity->'mismatches'), 0) = 0;
  insert into lab.ws_assessments (owner_id, workspace_id, scenario_key, mode, score, passed, remediation, breakdown, seed, graded_by, client_score, grader, integrity, run_id)
  values (p_user, p_workspace, p_scenario, p_mode, greatest(0, least(100, p_score)), p_passed and v_ok, p_remediation, coalesce(p_breakdown, '{}'::jsonb), v_ws.seed,
          'server', case when p_client_score between 0 and 100 then p_client_score end, left(p_grader, 64), p_integrity, p_run)
  returning id into v_id;
  if v_ws.type = 'assessment' or p_mode = 'assessment' then
    if v_ws.id is not null then update lab.ws_workspaces set locked = true, status = 'submitted', updated_at = now() where id = v_ws.id; v_locked := true; end if;
  end if;
  insert into lab.ws_activity (owner_id, workspace_id, app, type, summary, payload)
  values (p_user, p_workspace, 'workplace', 'assessment.submitted', 'Scenario graded on the server: ' || greatest(0, least(100, p_score)) || '/100',
          jsonb_build_object('assessment_id', v_id, 'remediation', p_remediation, 'graded_by', 'server', 'integrity_ok', v_ok));
  return jsonb_build_object('ok', true, 'assessment_id', v_id, 'locked', v_locked, 'graded_by', 'server');
end $$;

-- ---------------------------------------------------------------- what may count as formal evidence
create or replace view lab.formal_results with (security_invoker = true) as
  select a.* from lab.ws_assessments a
  where a.graded_by = 'server' and a.mode = 'assessment' and a.passed and not a.remediation
    and coalesce(jsonb_array_length(a.integrity->'mismatches'), 0) = 0;
revoke all on lab.formal_results from public, anon, authenticated;

create or replace function lab_private.formal_evidence_ok(p_user uuid, p_scenario text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from lab.formal_results where owner_id = p_user and scenario_key = p_scenario);
$$;

-- assessments list now says who graded each row
create or replace function public.lab_ws_assessments(p_workspace uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  return jsonb_build_object('ok', true, 'assessments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'workspace_id', a.workspace_id, 'scenario_key', a.scenario_key, 'mode', a.mode,
      'score', a.score, 'passed', a.passed, 'remediation', a.remediation, 'breakdown', a.breakdown, 'submitted_at', a.submitted_at,
      'graded_by', a.graded_by, 'client_score', a.client_score, 'integrity_ok', coalesce(jsonb_array_length(a.integrity->'mismatches'), 0) = 0) order by a.submitted_at desc)
    from lab.ws_assessments a where a.owner_id = v_uid and (p_workspace is null or a.workspace_id = p_workspace)), '[]'::jsonb));
end $$;

revoke all on function public.lab_grade_load(uuid, uuid) from public, anon, authenticated;
revoke all on function public.lab_grade_record(uuid, uuid, text, text, uuid, int, boolean, boolean, jsonb, int, text, jsonb) from public, anon, authenticated;
revoke all on function lab_private.formal_evidence_ok(uuid, text) from public, anon, authenticated;
grant execute on function public.lab_grade_load(uuid, uuid) to service_role;
grant execute on function public.lab_grade_record(uuid, uuid, text, text, uuid, int, boolean, boolean, jsonb, int, text, jsonb) to service_role;
grant execute on function lab_private.formal_evidence_ok(uuid, text) to service_role;
revoke all on function public.lab_ws_submit(uuid, text, text, int, boolean, boolean, jsonb) from public, anon;
grant execute on function public.lab_ws_submit(uuid, text, text, int, boolean, boolean, jsonb) to authenticated;
revoke all on function public.lab_ws_assessments(uuid) from public, anon;
grant execute on function public.lab_ws_assessments(uuid) to authenticated;
