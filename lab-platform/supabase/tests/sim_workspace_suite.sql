-- JOVLIS Simulation Lab: workspaces, snapshots, branches, assessments (DEV ONLY).
-- Synthetic users and records; everything is rolled back at the end.
create temp table sim_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  a  uuid := gen_random_uuid();   -- synthetic administrator
  s1 uuid := gen_random_uuid();   -- student with a Starter plan
  s2 uuid := gen_random_uuid();   -- another student with a Starter plan
  sub1 uuid := gen_random_uuid(); sub2 uuid := gen_random_uuid();
  wa uuid; wb uuid; wx uuid; wasm uuid; snap uuid; br jsonb;
  c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); cx uuid := gen_random_uuid(); ca uuid := gen_random_uuid();
  r jsonb;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'simtest-' || u || '@jovlis-dev.example', '', now(), now()
    from unnest(array[a, s1, s2]) u;
    insert into lab.user_roles (user_id, role) values (a, 'admin'), (s1, 'student'), (s2, 'student');
    insert into lab.subscriptions (id, user_id, plan_code, status, billing_interval, current_period_start, current_period_end)
    values (sub1, s1, 'starter', 'active', 'month', now() - interval '1 day', now() + interval '29 days'),
           (sub2, s2, 'starter', 'active', 'month', now() - interval '1 day', now() + interval '29 days');
    insert into lab.subscription_programmes values (sub1, 'SA'), (sub2, 'SA');
    -- the recovery scenario is CR Level 2: since Phase 1 the server checks scenario entitlements, so s1 holds one
    insert into lab.legacy_entitlements (user_id, programme_code, max_level, source) values (s1, 'CR', 2, 'suite-fixture');

    -- ------------------------------------------------ privileges
    results := results || jsonb_build_object('name','visitors who are not signed in cannot call any workspace function','pass',
      not has_function_privilege('anon','public.lab_ws_create_workspace(text,text,text,text,text,uuid)','execute')
      and not has_function_privilege('anon','public.lab_ws_snapshot(uuid,text,text)','execute')
      and not has_function_privilege('anon','public.lab_ws_restore(uuid)','execute')
      and not has_function_privilege('anon','public.lab_ws_branch(uuid,text,text)','execute')
      and not has_function_privilege('anon','public.lab_ws_submit(uuid,text,text,int,boolean,boolean,jsonb)','execute')
      and not has_function_privilege('anon','public.lab_admin_ws_review(int)','execute')
      and has_function_privilege('authenticated','public.lab_ws_create_workspace(text,text,text,text,text,uuid)','execute'));
    results := results || jsonb_build_object('name','signed-in users cannot read or write the new tables directly','pass',
      not has_table_privilege('authenticated','lab.ws_workspaces','select') and not has_table_privilege('authenticated','lab.ws_snapshots','select')
      and not has_table_privilege('authenticated','lab.ws_record_history','select') and not has_table_privilege('authenticated','lab.ws_assessments','insert'));
    results := results || jsonb_build_object('name','row level security is on for the new tables','pass',
      (select bool_and(relrowsecurity) from pg_class where oid in ('lab.ws_workspaces'::regclass, 'lab.ws_snapshots'::regclass, 'lab.ws_record_history'::regclass, 'lab.ws_assessments'::regclass)));

    -- ------------------------------------------------ student 1: programme workspace + two task workspaces
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s1, 'role', 'authenticated')::text, true);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', c1, 'app','crm','kind','contact','data','{"first":"Prog","email":"prog@x.example"}'::jsonb)));
    results := results || jsonb_build_object('name','a student can save in the programme workspace','pass', (r->>'ok')::boolean, 'detail', r);
    r := public.lab_ws_create_workspace('task', 'Outbound campaign', 'SA', 'sa.outbound_campaign', 'seed-1');
    wa := (r#>>'{workspace,id}')::uuid;
    results := results || jsonb_build_object('name','a student can create a task workspace','pass', wa is not null and r#>>'{workspace,type}' = 'task', 'detail', r);
    r := public.lab_ws_create_workspace('task', 'Recovery', 'SA', 'cr.deliverability_recovery', 'seed-2');
    wb := (r#>>'{workspace,id}')::uuid;
    r := public.lab_ws_create_workspace('demo', 'Demo', null, null, null);
    results := results || jsonb_build_object('name','students cannot create demonstration workspaces','pass', not coalesce((r->>'ok')::boolean, false), 'detail', r);

    r := public.lab_ws_bootstrap('[]'::jsonb, 0, wa);
    results := results || jsonb_build_object('name','a new task workspace starts empty (programme records are not copied)','pass', jsonb_array_length(r->'records') = 0 and r#>>'{workspace,id}' = wa::text, 'detail', r->'workspace');
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', c2, 'app','crm','kind','contact','data','{"first":"TaskA","email":"a@x.example"}'::jsonb),
                                              jsonb_build_object('app','workplace','kind','persona','data','{"lead_id":"L0001"}'::jsonb)), '[]'::jsonb, wa);
    results := results || jsonb_build_object('name','a student can save CRM and engine records in a task workspace','pass', (r->>'ok')::boolean and jsonb_array_length(r->'records') = 2, 'detail', r);
    r := public.lab_ws_bootstrap('[]'::jsonb, 0, null);
    results := results || jsonb_build_object('name','the programme workspace does not see task workspace records','pass',
      not exists (select 1 from jsonb_array_elements(r->'records') x where x->>'id' = c2::text) and exists (select 1 from jsonb_array_elements(r->'records') x where x->>'id' = c1::text));
    r := public.lab_ws_bootstrap('[]'::jsonb, 0, wb);
    results := results || jsonb_build_object('name','another task workspace of the same student does not see them either','pass', jsonb_array_length(r->'records') = 0);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', c2, 'app','crm','kind','contact','data','{"first":"Moved"}'::jsonb)), '[]'::jsonb, wb);
    results := results || jsonb_build_object('name','a record cannot be changed from another workspace','pass', r#>>'{error,reason}' = 'not_found', 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', c1, 'app','crm','kind','contact','data','{"first":"Moved"}'::jsonb)), '[]'::jsonb, wa);
    results := results || jsonb_build_object('name','a programme record cannot be changed from a task workspace','pass', r#>>'{error,reason}' = 'not_found', 'detail', r);

    -- history
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', c2, 'app','crm','kind','contact','data','{"first":"TaskA2","email":"a@x.example"}'::jsonb)), '[]'::jsonb, wa);
    r := public.lab_ws_history(c2);
    results := results || jsonb_build_object('name','changes keep a version history','pass', r#>>'{history,0,data,first}' = 'TaskA' and (r#>>'{history,0,version}')::int = 1, 'detail', r);

    -- snapshots and restore
    r := public.lab_ws_snapshot(wa, 'Before cleaning', 'manual');
    snap := (r->>'snapshot_id')::uuid;
    results := results || jsonb_build_object('name','a snapshot records the workspace','pass', snap is not null and (r->>'records')::int = 2, 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', c2, 'app','crm','kind','contact','data','{"first":"Broken"}'::jsonb),
                                              jsonb_build_object('id', cx, 'app','crm','kind','contact','data','{"first":"Extra"}'::jsonb)), '[]'::jsonb, wa);
    r := public.lab_ws_restore(snap);
    results := results || jsonb_build_object('name','restore brings records back and hides records created later','pass', (r->>'ok')::boolean and (r->>'hidden')::int = 1, 'detail', r);
    r := public.lab_ws_bootstrap('[]'::jsonb, 0, wa);
    results := results || jsonb_build_object('name','after restore the workspace matches the snapshot','pass',
      jsonb_array_length(r->'records') = 2 and exists (select 1 from jsonb_array_elements(r->'records') x where x->>'id' = c2::text and x#>>'{data,first}' = 'TaskA2'), 'detail', r->'records');
    r := public.lab_ws_snapshots(wa);
    results := results || jsonb_build_object('name','restoring first saves the current state as a snapshot','pass', jsonb_array_length(r->'snapshots') = 2, 'detail', r);

    -- branch
    br := public.lab_ws_branch(snap, 'Second attempt', 'task');
    wx := (br#>>'{workspace,id}')::uuid;
    r := public.lab_ws_bootstrap('[]'::jsonb, 0, wx);
    results := results || jsonb_build_object('name','branching opens a new workspace with copies under new ids','pass',
      (br->>'ok')::boolean and br#>>'{workspace,parent_id}' = wa::text and jsonb_array_length(r->'records') = 2
      and not exists (select 1 from jsonb_array_elements(r->'records') x where x->>'id' in (c2::text)), 'detail', br);

    -- re-login restores the last workspace
    perform public.lab_ws_bootstrap('[]'::jsonb, 0, wa);
    r := public.lab_ws_bootstrap('[]'::jsonb, 0, null, true);
    results := results || jsonb_build_object('name','after signing in again the last workspace opens','pass', r#>>'{workspace,id}' = wa::text, 'detail', r->'workspace');

    -- assessment: submit locks
    r := public.lab_ws_create_workspace('assessment', 'Recovery assessment', 'SA', 'cr.deliverability_recovery', 'seed-3');
    wasm := (r#>>'{workspace,id}')::uuid;
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', ca, 'app','crm','kind','contact','data','{"first":"Asm"}'::jsonb)), '[]'::jsonb, wasm);
    r := public.lab_ws_submit(wasm, 'cr.deliverability_recovery', 'assessment', 64, false, true, '{"violations":["sent to opted-out"]}'::jsonb);
    results := results || jsonb_build_object('name','the browser cannot record an assessment score (server grading required)','pass', r#>>'{error,reason}' = 'server_grading_required', 'detail', r);
    -- what the lab-grade Edge Function does with the service role after grading the saved records
    r := public.lab_grade_record(s1, wasm, 'cr.deliverability_recovery', 'assessment', null, 64, false, true, '{"violations":["sent to opted-out"]}'::jsonb, 64, 'test', '{"mismatches":[]}'::jsonb);
    results := results || jsonb_build_object('name','submitting an assessment saves the score and locks the workspace','pass', (r->>'ok')::boolean and (r->>'locked')::boolean, 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', ca, 'app','crm','kind','contact','data','{"first":"Changed"}'::jsonb)), '[]'::jsonb, wasm);
    results := results || jsonb_build_object('name','a submitted assessment workspace refuses changes','pass', r#>>'{error,reason}' = 'workspace_locked', 'detail', r);
    r := public.lab_ws_submit(wasm, 'cr.deliverability_recovery', 'assessment', 99, true, false, '{}'::jsonb);
    results := results || jsonb_build_object('name','an assessment cannot be submitted twice','pass', not coalesce((r->>'ok')::boolean, false), 'detail', r);
    r := public.lab_ws_assessments(wasm);
    results := results || jsonb_build_object('name','the student sees their own assessment result','pass', jsonb_array_length(r->'assessments') = 1 and (r#>>'{assessments,0,remediation}')::boolean, 'detail', r);
    r := public.lab_admin_ws_review(10);
    results := results || jsonb_build_object('name','students cannot use the administrator review','pass', r#>>'{error,reason}' = 'forbidden', 'detail', r);

    -- ------------------------------------------------ student 2 cannot reach student 1's workspaces
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s2, 'role', 'authenticated')::text, true);
    r := public.lab_ws_bootstrap('[]'::jsonb, 0, wa);
    results := results || jsonb_build_object('name','another student cannot open the workspace (falls back to their own)','pass', r#>>'{workspace,id}' is null and jsonb_array_length(r->'records') = 0, 'detail', r->'workspace');
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','crm','kind','contact','data','{"first":"Intruder"}'::jsonb)), '[]'::jsonb, wa);
    results := results || jsonb_build_object('name','another student cannot save into the workspace','pass', r#>>'{error,reason}' = 'workspace_not_found', 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', c2, 'app','crm','kind','contact','data','{"first":"Intruder"}'::jsonb)));
    results := results || jsonb_build_object('name','another student cannot change a record by its id','pass', r#>>'{error,reason}' = 'not_found', 'detail', r);
    r := public.lab_ws_snapshot(wa, 'steal', 'manual');
    results := results || jsonb_build_object('name','another student cannot snapshot the workspace','pass', r#>>'{error,reason}' = 'workspace_not_found', 'detail', r);
    r := public.lab_ws_restore(snap);
    results := results || jsonb_build_object('name','another student cannot restore the snapshot','pass', r#>>'{error,reason}' = 'not_found', 'detail', r);
    r := public.lab_ws_branch(snap, 'copy', 'task');
    results := results || jsonb_build_object('name','another student cannot branch the snapshot','pass', r#>>'{error,reason}' = 'not_found', 'detail', r);
    r := public.lab_ws_history(c2);
    results := results || jsonb_build_object('name','another student cannot read the version history','pass', jsonb_array_length(coalesce(r->'history','[]'::jsonb)) = 0, 'detail', r);
    r := public.lab_ws_workspaces();
    results := results || jsonb_build_object('name','another student lists none of these workspaces','pass', not exists (select 1 from jsonb_array_elements(r->'workspaces') x where x->>'id' in (wa::text, wb::text, wx::text, wasm::text)), 'detail', r);

    -- ------------------------------------------------ administrator
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_ws_create_workspace('demo', 'Demo', null, null, null);
    results := results || jsonb_build_object('name','administrators can create demonstration workspaces','pass', (r->>'ok')::boolean, 'detail', r);
    r := public.lab_admin_ws_review(50);
    results := results || jsonb_build_object('name','administrators can review submissions','pass', (r->>'ok')::boolean and exists (select 1 from jsonb_array_elements(r->'assessments') x where x->>'workspace_id' = wasm::text), 'detail', r->'assessments');

    perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'P0001', message = 'sim_suite_rollback';
  exception when others then
    if sqlerrm <> 'sim_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into sim_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from sim_test_results order by n;
