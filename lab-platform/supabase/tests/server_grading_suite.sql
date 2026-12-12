-- JOVLIS Simulation Lab: server-authoritative grading (BUG-08). DEV ONLY.
-- Synthetic users and records; everything is rolled back at the end.
-- The grading itself runs in the Edge Function lab-grade; this suite checks the database side:
-- who may record what, what counts as formal evidence, and that browser scores never do.
create temp table grade_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid();
  sub1 uuid := gen_random_uuid(); sub2 uuid := gen_random_uuid();
  wt uuid; wasm uuid; wasm2 uuid; wbad uuid;
  r jsonb; n int;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'gradetest-' || u || '@jovlis-dev.example', '', now(), now()
    from unnest(array[s1, s2]) u;
    insert into lab.user_roles (user_id, role) values (s1, 'student'), (s2, 'student');
    insert into lab.subscriptions (id, user_id, plan_code, status, billing_interval, current_period_start, current_period_end)
    values (sub1, s1, 'starter', 'active', 'month', now() - interval '1 day', now() + interval '29 days'),
           (sub2, s2, 'starter', 'active', 'month', now() - interval '1 day', now() + interval '29 days');
    insert into lab.subscription_programmes values (sub1, 'SA'), (sub2, 'SA');

    -- ------------------------------------------------ privileges
    results := results || jsonb_build_object('name','students and visitors cannot call the grader functions (service role only)','pass',
      not has_function_privilege('authenticated','public.lab_grade_record(uuid,uuid,text,text,uuid,int,boolean,boolean,jsonb,int,text,jsonb)','execute')
      and not has_function_privilege('anon','public.lab_grade_record(uuid,uuid,text,text,uuid,int,boolean,boolean,jsonb,int,text,jsonb)','execute')
      and not has_function_privilege('authenticated','public.lab_grade_load(uuid,uuid)','execute')
      and not has_function_privilege('anon','public.lab_grade_load(uuid,uuid)','execute')
      and has_function_privilege('service_role','public.lab_grade_record(uuid,uuid,text,text,uuid,int,boolean,boolean,jsonb,int,text,jsonb)','execute')
      and has_function_privilege('service_role','public.lab_grade_load(uuid,uuid)','execute'));
    results := results || jsonb_build_object('name','students cannot read the formal results view or the evidence check','pass',
      not has_table_privilege('authenticated','lab.formal_results','select')
      and not has_function_privilege('authenticated','lab_private.formal_evidence_ok(uuid,text)','execute'));
    results := results || jsonb_build_object('name','students still cannot write assessment rows directly','pass',
      not has_table_privilege('authenticated','lab.ws_assessments','insert') and not has_table_privilege('authenticated','lab.ws_assessments','update'));

    -- ------------------------------------------------ practice (browser-calculated) results
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s1, 'role', 'authenticated')::text, true);
    r := public.lab_ws_create_workspace('task', 'Practice', 'SA', 'sa.outbound_campaign', 'seed-p');
    wt := (r#>>'{workspace,id}')::uuid;
    r := public.lab_ws_submit(wt, 'sa.outbound_campaign', 'free', 100, true, false, '{}'::jsonb);
    results := results || jsonb_build_object('name','a practice result can still be recorded from the browser, labelled as browser-graded','pass',
      (r->>'ok')::boolean and r->>'graded_by' = 'client' and not (r->>'locked')::boolean, 'detail', r);
    r := public.lab_ws_submit(wt, 'sa.outbound_campaign', 'assessment', 100, true, false, '{}'::jsonb);
    results := results || jsonb_build_object('name','the browser cannot record an Assessment-mode score, even in a task workspace','pass', r#>>'{error,reason}' = 'server_grading_required', 'detail', r);
    r := public.lab_ws_create_workspace('assessment', 'Formal', 'SA', 'sa.outbound_campaign', 'seed-a');
    wasm := (r#>>'{workspace,id}')::uuid;
    r := public.lab_ws_submit(wasm, 'sa.outbound_campaign', 'workplace', 100, true, false, '{}'::jsonb);
    results := results || jsonb_build_object('name','the browser cannot record any score in an assessment workspace, whatever mode it claims','pass', r#>>'{error,reason}' = 'server_grading_required', 'detail', r);
    select count(*) into n from lab.ws_workspaces where id = wasm and locked;
    results := results || jsonb_build_object('name','a refused browser submission does not lock the assessment workspace','pass', n = 0);
    r := public.lab_ws_create_workspace('assessment', 'Tampered', 'SA', 'sa.outbound_campaign', 'seed-b');
    wbad := (r#>>'{workspace,id}')::uuid;
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','workplace','kind','persona','data','{"lead_id":"L0001"}'::jsonb)), '[]'::jsonb, wasm);

    -- ------------------------------------------------ grader I/O (as the Edge Function, service role)
    perform set_config('request.jwt.claims', '', true);
    r := public.lab_grade_load(s1, wasm);
    results := results || jsonb_build_object('name','the grader reads the student''s saved records and the stored seed for the workspace','pass',
      (r->>'ok')::boolean and r#>>'{workspace,seed}' = 'seed-a' and r#>>'{workspace,type}' = 'assessment'
      and jsonb_array_length(r->'records') = 1 and r ? 'now' and jsonb_typeof(r->'activity') = 'array', 'detail', r->'workspace');
    r := public.lab_grade_load(s2, wasm);
    results := results || jsonb_build_object('name','the grader refuses to read another student''s workspace','pass', r#>>'{error,reason}' = 'workspace_forbidden', 'detail', r);
    r := public.lab_grade_record(s2, wasm, 'sa.outbound_campaign', 'assessment', null, 90, true, false, '{}'::jsonb, 90, 'test', '{"mismatches":[]}'::jsonb);
    results := results || jsonb_build_object('name','a result cannot be recorded against another student''s workspace','pass', r#>>'{error,reason}' = 'workspace_forbidden', 'detail', r);

    r := public.lab_grade_record(s1, wasm, 'sa.outbound_campaign', 'assessment', gen_random_uuid(), 84, true, false, '{"categories":[]}'::jsonb, 87, 'grade-test', '{"mismatches":[],"seed_checked":true}'::jsonb);
    results := results || jsonb_build_object('name','a server-graded assessment is recorded as graded_by server and locks the workspace','pass',
      (r->>'ok')::boolean and (r->>'locked')::boolean and r->>'graded_by' = 'server'
      and exists (select 1 from lab.ws_assessments where workspace_id = wasm and graded_by = 'server' and score = 84 and client_score = 87 and grader = 'grade-test' and seed = 'seed-a'), 'detail', r);
    r := public.lab_grade_record(s1, wasm, 'sa.outbound_campaign', 'assessment', null, 100, true, false, '{}'::jsonb, 100, 'grade-test', '{"mismatches":[]}'::jsonb);
    results := results || jsonb_build_object('name','a submitted assessment cannot be graded again','pass', r#>>'{error,reason}' = 'workspace_locked', 'detail', r);

    r := public.lab_grade_record(s1, wbad, 'sa.outbound_campaign', 'assessment', null, 95, true, false, '{}'::jsonb, 95, 'grade-test', '{"mismatches":["L0003: do_not_contact altered"]}'::jsonb);
    results := results || jsonb_build_object('name','an attempt with changed hidden data is stored as not passed whatever the score','pass',
      (r->>'ok')::boolean and exists (select 1 from lab.ws_assessments where workspace_id = wbad and not passed and score = 95), 'detail', r);

    -- ------------------------------------------------ what counts as formal evidence
    insert into lab.ws_assessments (owner_id, workspace_id, scenario_key, mode, score, passed, remediation, seed, graded_by)
    values (s1, null, 'cr.deliverability_recovery', 'assessment', 100, true, false, 'x', 'client');
    results := results || jsonb_build_object('name','a server-graded, passed, clean assessment counts as formal evidence','pass', lab_private.formal_evidence_ok(s1, 'sa.outbound_campaign'));
    results := results || jsonb_build_object('name','a browser-graded row never counts as formal evidence, even at 100 and passed','pass', not lab_private.formal_evidence_ok(s1, 'cr.deliverability_recovery'));
    results := results || jsonb_build_object('name','practice results and integrity failures are not in the formal results','pass',
      not exists (select 1 from lab.formal_results where workspace_id in (wt, wbad)) and (select count(*) from lab.formal_results where owner_id = s1) = 1);
    results := results || jsonb_build_object('name','another student has no formal evidence from these results','pass', not lab_private.formal_evidence_ok(s2, 'sa.outbound_campaign'));

    -- ------------------------------------------------ the student's own list says who graded each result
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s1, 'role', 'authenticated')::text, true);
    r := public.lab_ws_assessments(null);
    results := results || jsonb_build_object('name','the student''s results list shows who graded each result and the integrity outcome','pass',
      exists (select 1 from jsonb_array_elements(r->'assessments') x where x->>'workspace_id' = wasm::text and x->>'graded_by' = 'server' and (x->>'integrity_ok')::boolean and (x->>'client_score')::int = 87)
      and exists (select 1 from jsonb_array_elements(r->'assessments') x where x->>'workspace_id' = wt::text and x->>'graded_by' = 'client')
      and exists (select 1 from jsonb_array_elements(r->'assessments') x where x->>'workspace_id' = wbad::text and not (x->>'integrity_ok')::boolean), 'detail', r);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s2, 'role', 'authenticated')::text, true);
    r := public.lab_ws_assessments(null);
    results := results || jsonb_build_object('name','another student sees none of these results','pass', jsonb_array_length(r->'assessments') = 0, 'detail', r);

    perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'P0001', message = 'grade_suite_rollback';
  exception when others then
    if sqlerrm <> 'grade_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into grade_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from grade_test_results order by n;
