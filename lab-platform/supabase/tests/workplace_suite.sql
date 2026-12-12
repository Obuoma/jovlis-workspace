-- JOVLIS Simulation Lab shared workplace store: database test suite (DEV ONLY).
-- Synthetic users and records; everything is rolled back at the end.
-- Like the real client, each load sends seed records with freshly generated ids.
create temp table ws_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  a  uuid := gen_random_uuid();   -- synthetic administrator
  s1 uuid := gen_random_uuid();   -- student with a Starter plan in Virtual Assistance
  s2 uuid := gen_random_uuid();   -- signed-in student with no plan
  sub uuid := gen_random_uuid();
  req uuid := gen_random_uuid(); proj uuid := gen_random_uuid(); fold uuid := gen_random_uuid();
  busy uuid := gen_random_uuid(); mtg uuid := gen_random_uuid(); rec_id uuid;
  r jsonb; seed jsonb; v int; ver int;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'wstest-' || u || '@jovlis-dev.example', '', now(), now()
    from unnest(array[a, s1, s2]) u;
    insert into lab.user_roles (user_id, role) values (a, 'admin'), (s1, 'student'), (s2, 'student');
    insert into lab.subscriptions (id, user_id, plan_code, status, billing_interval, current_period_start, current_period_end)
    values (sub, s1, 'starter', 'active', 'month', now() - interval '1 day', now() + interval '29 days');
    insert into lab.subscription_programmes values (sub, 'VA');

    -- ------------------------------------------------ privileges
    results := results || jsonb_build_object('name','visitors who are not signed in cannot call any workplace function','pass',
      not has_function_privilege('anon','public.lab_ws_bootstrap(jsonb,int,uuid,boolean)','execute')
      and not has_function_privilege('anon','public.lab_ws_save(jsonb,jsonb,uuid)','execute')
      and not has_function_privilege('anon','public.lab_ws_reset(text,uuid)','execute')
      and not has_function_privilege('anon','public.lab_ws_scenario_check(text)','execute'));
    results := results || jsonb_build_object('name','signed-in users cannot read or write the workplace tables directly','pass',
      not has_table_privilege('authenticated','lab.ws_records','select')
      and not has_table_privilege('authenticated','lab.ws_records','update')
      and not has_table_privilege('anon','lab.ws_records','select')
      and not has_function_privilege('authenticated','lab_private.app_allowed(uuid,text)','execute'));
    results := results || jsonb_build_object('name','row level security is on for every workplace table','pass',
      (select bool_and(relrowsecurity) from pg_class where oid in ('lab.ws_records'::regclass, 'lab.ws_activity'::regclass, 'lab.ws_state'::regclass)));

    seed := jsonb_build_array(
      jsonb_build_object('id', req, 'app','mail','kind','email','seed_key','va.mail.request','data', jsonb_build_object(
        'folder','inbox','thread_id','t-req','subject','Meeting with Northwind',
        'scenario', jsonb_build_object('dates', jsonb_build_array('2027-01-05','2027-01-06'), 'from','14:00','to','17:00',
          'tz','Africa/Lagos','minutes',45,'guest_email','daniel.reyes@northwind-logistics.example','exec_email','amara.okafor@kestrelvine.example'))),
      jsonb_build_object('id', proj, 'app','projects','kind','project','seed_key','va.project.northwind','data', jsonb_build_object('name','Northwind Partnership')),
      jsonb_build_object('id', fold, 'app','drive','kind','folder','seed_key','va.folder.meetings','data', jsonb_build_object('name','Meetings')),
      jsonb_build_object('id', busy, 'app','calendar','kind','event','seed_key','va.ev.boardprep','data', jsonb_build_object(
        'title','Board prep','start','2027-01-05T14:00:00+01:00','end','2027-01-05T15:30:00+01:00')),
      jsonb_build_object('app','helpdesk','kind','ticket','seed_key','va.helpdesk.t1','data', '{}'::jsonb));

    -- ------------------------------------------------ not signed in / no plan
    perform set_config('request.jwt.claims', '', true);
    results := results || jsonb_build_object('name','without a session the workplace refuses to load','pass',
      public.lab_ws_bootstrap()#>>'{error,reason}' = 'not_signed_in');

    perform set_config('request.jwt.claims', jsonb_build_object('sub', s2, 'role', 'authenticated')::text, true);
    r := public.lab_ws_bootstrap(seed, 1);
    results := results || jsonb_build_object('name','a student with no plan gets no company records','pass',
      jsonb_array_length(r->'records') = 0 and r#>>'{apps,crm,reason}' = 'subscription_inactive', 'detail', r->'apps'->'crm');
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','crm','kind','contact','data','{"name":"x"}'::jsonb)));
    results := results || jsonb_build_object('name','a student with no plan cannot save into the CRM','pass',
      r#>>'{error,reason}' = 'subscription_inactive', 'detail', r);

    -- ------------------------------------------------ a student with a plan
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s1, 'role', 'authenticated')::text, true);
    r := public.lab_ws_bootstrap(seed, 1);
    results := results || jsonb_build_object('name','a subscribed student gets the company records for apps in their plan','pass',
      jsonb_array_length(r->'records') = 4, 'detail', jsonb_array_length(r->'records'));
    results := results || jsonb_build_object('name','applications that are not built yet stay closed to students','pass',
      r#>>'{apps,helpdesk,reason}' = 'not_available'
      and not exists (select 1 from lab.ws_records where owner_id = s1 and app = 'helpdesk'), 'detail', r->'apps'->'helpdesk');
    r := public.lab_ws_bootstrap(seed, 1);
    results := results || jsonb_build_object('name','loading again does not duplicate the company records','pass',
      jsonb_array_length(r->'records') = 4);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','helpdesk','kind','ticket','data','{}'::jsonb)));
    results := results || jsonb_build_object('name','a student cannot save into an application that is not built','pass',
      r#>>'{error,reason}' = 'not_available', 'detail', r);

    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','crm','kind','contact','data','{"name":"Practice contact"}'::jsonb)),
                            jsonb_build_array(jsonb_build_object('app','crm','type','crm.contact_created','summary','Added a contact')));
    rec_id := (r#>>'{records,0,id}')::uuid;
    results := results || jsonb_build_object('name','a student can create a record, and it is logged as evidence','pass',
      (r->>'ok')::boolean and (r#>>'{records,0,version}')::int = 1
      and exists (select 1 from lab.ws_activity where owner_id = s1 and type = 'crm.contact_created'), 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', rec_id, 'app','crm','kind','contact','data','{"name":"Edited"}'::jsonb,'expected_version',1)));
    results := results || jsonb_build_object('name','an edit with the current version is saved and bumps the version','pass',
      (r#>>'{records,0,version}')::int = 2 and r#>>'{records,0,data,name}' = 'Edited', 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', rec_id, 'app','crm','kind','contact','data','{"name":"Stale"}'::jsonb,'expected_version',1)));
    results := results || jsonb_build_object('name','an edit based on an old version is refused as a conflict','pass',
      r#>>'{error,reason}' = 'version_conflict' and (select data->>'name' from lab.ws_records where id = rec_id) = 'Edited', 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(
      jsonb_build_object('app','crm','kind','contact','data','{"name":"Should not exist"}'::jsonb),
      jsonb_build_object('id', rec_id, 'app','crm','kind','contact','data','{"name":"x"}'::jsonb,'expected_version',1)));
    results := results || jsonb_build_object('name','a batch with one bad item saves nothing','pass',
      r#>>'{error,reason}' = 'version_conflict'
      and not exists (select 1 from lab.ws_records where owner_id = s1 and data->>'name' = 'Should not exist'));
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', rec_id, 'app','mail','kind','contact','data','{"name":"via mail"}'::jsonb)));
    results := results || jsonb_build_object('name','a record cannot be edited under another application''s permission','pass',
      r#>>'{error,reason}' = 'not_found' and (select data->>'name' from lab.ws_records where id = rec_id) = 'Edited', 'detail', r);

    -- ------------------------------------------------ isolation between students
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s2, 'role', 'authenticated')::text, true);
    insert into lab.subscriptions (user_id, plan_code, status, billing_interval, current_period_start, current_period_end)
    values (s2, 'mastery', 'active', 'month', now() - interval '1 day', now() + interval '29 days');
    r := public.lab_ws_bootstrap('[]'::jsonb, 0);
    results := results || jsonb_build_object('name','another student never sees the first student''s records','pass',
      not exists (select 1 from jsonb_array_elements(r->'records') x where (x->>'id')::uuid = rec_id)
      and not exists (select 1 from jsonb_array_elements(r->'activity') x where x->>'type' = 'crm.contact_created'));
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', rec_id, 'app','crm','kind','contact','data','{"name":"Hijacked"}'::jsonb)));
    results := results || jsonb_build_object('name','another student cannot overwrite the first student''s record, even knowing its id','pass',
      r#>>'{error,reason}' = 'not_found' and (select data->>'name' from lab.ws_records where id = rec_id) = 'Edited', 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', rec_id, 'app','crm','kind','contact','deleted', true)));
    results := results || jsonb_build_object('name','another student cannot delete the first student''s record','pass',
      r#>>'{error,reason}' = 'not_found' and (select deleted_at is null from lab.ws_records where id = rec_id));
    begin
      set local role authenticated;
      select count(*) into v from lab.ws_records where owner_id = s1;
      reset role;
      results := results || jsonb_build_object('name','direct table access as a signed-in user returns nothing','pass', v = 0, 'detail', v);
    exception when insufficient_privilege then
      results := results || jsonb_build_object('name','direct table access as a signed-in user returns nothing','pass', true, 'detail', 'permission denied');
    end;

    -- ------------------------------------------------ administrator
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_ws_bootstrap(replace(replace(replace(replace(seed::text, req::text, gen_random_uuid()::text), proj::text, gen_random_uuid()::text), fold::text, gen_random_uuid()::text), busy::text, gen_random_uuid()::text)::jsonb, 1);
    results := results || jsonb_build_object('name','the administrator can open every application, including unbuilt ones','pass',
      (select bool_and((value->>'allowed')::boolean) from jsonb_each(r->'apps')) and jsonb_array_length(r->'records') = 5, 'detail', r->'apps');
    perform public.lab_admin_set_preview('student', 'starter', array['VA']);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','helpdesk','kind','ticket','data','{}'::jsonb)));
    results := results || jsonb_build_object('name','in student preview the administrator gets student rules','pass',
      r#>>'{error,reason}' = 'not_available', 'detail', r);
    perform public.lab_admin_set_preview('off');

    -- ------------------------------------------------ the executive meeting scenario (student s1)
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s1, 'role', 'authenticated')::text, true);
    r := public.lab_ws_scenario_check();
    results := results || jsonb_build_object('name','before any work, no scenario check passes','pass',
      (r->>'started')::boolean and not exists (select 1 from jsonb_array_elements(r->'checks') c where (c->>'passed')::boolean), 'detail', r);
    -- clashing meeting first: Tuesday 14:30 overlaps board prep
    perform public.lab_ws_log(jsonb_build_array(jsonb_build_object('app','calendar','type','calendar.viewed','summary','Week view')));
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('id', mtg, 'app','calendar','kind','event','data', jsonb_build_object(
      'title','Northwind intro','start','2027-01-05T14:30:00+01:00','end','2027-01-05T15:15:00+01:00','source_record', req,
      'attendees', jsonb_build_array('daniel.reyes@northwind-logistics.example','amara.okafor@kestrelvine.example')))));
    r := public.lab_ws_scenario_check();
    results := results || jsonb_build_object('name','a meeting that clashes with board prep fails the conflict check','pass',
      exists (select 1 from jsonb_array_elements(r->'checks') c where c->>'key' = 'meeting' and (c->>'passed')::boolean)
      and exists (select 1 from jsonb_array_elements(r->'checks') c where c->>'key' = 'conflict' and not (c->>'passed')::boolean), 'detail', r);
    -- move it to Tuesday 15:30-16:15 (free) and finish the workflow
    select version into ver from lab.ws_records where id = mtg;
    r := public.lab_ws_save(jsonb_build_array(
      jsonb_build_object('id', mtg, 'app','calendar','kind','event','expected_version', ver, 'data', jsonb_build_object(
        'title','Northwind intro','start','2027-01-05T15:30:00+01:00','end','2027-01-05T16:15:00+01:00','source_record', req,
        'attendees', jsonb_build_array('daniel.reyes@northwind-logistics.example','amara.okafor@kestrelvine.example'))),
      jsonb_build_object('app','documents','kind','doc','data', jsonb_build_object('title','Agenda','event_id', mtg, 'folder_id', fold,
        'text', 'Agenda: introductions, Northwind logistics partnership scope, pricing questions, next steps and owners for follow-up.')),
      jsonb_build_object('app','mail','kind','email','data', jsonb_build_object('folder','sent','thread_id','t-req','subject','Re: Meeting with Northwind',
        'to', jsonb_build_array('daniel.reyes@northwind-logistics.example'), 'cc', jsonb_build_array('amara.okafor@kestrelvine.example'))),
      jsonb_build_object('app','projects','kind','task','data', jsonb_build_object('title','Send pricing pack','project_id', proj, 'due','2027-01-07')),
      jsonb_build_object('app','projects','kind','task','data', jsonb_build_object('title','Book follow-up','project_id', proj, 'due','2027-01-12'))));
    results := results || jsonb_build_object('name','the multi-app scheduling action saves as one batch','pass', (r->>'ok')::boolean and jsonb_array_length(r->'records') = 5, 'detail', r->'error');
    r := public.lab_ws_scenario_check();
    results := results || jsonb_build_object('name','the completed workflow passes all seven server checks','pass',
      (select count(*) from jsonb_array_elements(r->'checks') c where (c->>'passed')::boolean) = 7, 'detail', r);

    -- the other student's checks are unaffected
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s2, 'role', 'authenticated')::text, true);
    r := public.lab_ws_scenario_check();
    results := results || jsonb_build_object('name','scenario checks only ever read the caller''s own records','pass', not (r->>'started')::boolean, 'detail', r);

    -- ------------------------------------------------ reset
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s1, 'role', 'authenticated')::text, true);
    r := public.lab_ws_reset();
    results := results || jsonb_build_object('name','reset hides the student''s records without deleting them','pass',
      (r->>'ok')::boolean and not exists (select 1 from lab.ws_records where owner_id = s1 and deleted_at is null)
      and exists (select 1 from lab.ws_records where owner_id = s1 and deleted_at is not null), 'detail', r);
    r := public.lab_ws_bootstrap(replace(replace(replace(replace(seed::text, req::text, gen_random_uuid()::text), proj::text, gen_random_uuid()::text), fold::text, gen_random_uuid()::text), busy::text, gen_random_uuid()::text)::jsonb, 1);
    results := results || jsonb_build_object('name','after reset the company loads fresh','pass', jsonb_array_length(r->'records') = 4, 'detail', jsonb_array_length(r->'records'));
    r := public.lab_ws_scenario_check();
    results := results || jsonb_build_object('name','after reset earlier evidence no longer counts','pass',
      not exists (select 1 from jsonb_array_elements(r->'checks') c where (c->>'passed')::boolean), 'detail', r);
    results := results || jsonb_build_object('name','the other student''s workspace is untouched by the reset','pass',
      exists (select 1 from lab.ws_state where owner_id = s2));

    perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'P0001', message = 'ws_suite_rollback';
  exception when others then
    if sqlerrm <> 'ws_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into ws_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from ws_test_results order by n;
