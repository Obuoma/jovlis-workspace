-- JOVLIS Lab Phase 1 safety: approved-data guard, safety events, moderation, dataset registry,
-- environments and scenario entitlements. DEV ONLY. Synthetic users; everything is rolled back.
create temp table safety_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  a uuid := gen_random_uuid(); s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid();
  sub1 uuid := gen_random_uuid(); sub2 uuid := gen_random_uuid();
  w uuid; wa uuid; r jsonb; n int; ev uuid; red text;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'safetytest-' || u || '@jovlis-dev.example', '', now(), now()
    from unnest(array[a, s1, s2]) u;
    insert into lab.user_roles (user_id, role) values (a, 'admin'), (s1, 'student'), (s2, 'student');
    insert into lab.subscriptions (id, user_id, plan_code, status, billing_interval, current_period_start, current_period_end)
    values (sub1, s1, 'starter', 'active', 'month', now() - interval '1 day', now() + interval '29 days'),
           (sub2, s2, 'starter', 'active', 'month', now() - interval '1 day', now() + interval '29 days');
    insert into lab.subscription_programmes values (sub1, 'SA'), (sub2, 'SA');

    -- ------------------------------------------------ privileges
    results := results || jsonb_build_object('name','students cannot call the guard internals or register datasets','pass',
      not has_function_privilege('authenticated','lab_private.guard_scan(text,text[])','execute')
      and not has_function_privilege('authenticated','lab_private.guard_check(uuid,uuid,text,text,jsonb,jsonb)','execute')
      and not has_function_privilege('authenticated','public.lab_dataset_register_instance(uuid,uuid,text,text,int,text[],text[])','execute')
      and not has_function_privilege('anon','public.lab_guard_check(text,text,uuid,text)','execute')
      and has_function_privilege('service_role','public.lab_dataset_register_instance(uuid,uuid,text,text,int,text[],text[])','execute'));
    results := results || jsonb_build_object('name','students cannot read safety events, datasets or instances directly','pass',
      not has_table_privilege('authenticated','lab.safety_events','select') and not has_table_privilege('authenticated','lab.dataset_instances','select')
      and not has_table_privilege('authenticated','lab.datasets','select'));

    -- ------------------------------------------------ environments and entitlements
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s1, 'role', 'authenticated')::text, true);
    r := public.lab_env_access();
    results := results || jsonb_build_object('name','four environments; a student cannot enter the planned Project Lab','pass',
      jsonb_array_length(r->'environments') = 4
      and exists (select 1 from jsonb_array_elements(r->'environments') e where e->>'key' = 'project' and not (e->>'allowed')::boolean and e->>'reason' = 'planned')
      and exists (select 1 from jsonb_array_elements(r->'environments') e where e->>'key' = 'simulation' and (e->>'allowed')::boolean)
      and (r#>>'{scenarios,sa.outbound_campaign,allowed}')::boolean and not (r#>>'{scenarios,cr.deliverability_recovery,allowed}')::boolean, 'detail', r);
    r := public.lab_ws_create_in('project', 'task', 'Team project', 'SA', 'sa.outbound_campaign', 'seed-x');
    results := results || jsonb_build_object('name','the server refuses a Project Lab workspace for a student','pass', r#>>'{error,reason}' = 'environment_refused', 'detail', r);
    r := public.lab_ws_create_in('simulation', 'task', 'Incident', 'CR', 'cr.deliverability_recovery', 'seed-y');
    results := results || jsonb_build_object('name','the server refuses a scenario outside the subscription (CR Level 2 for an SA Starter)','pass', r#>>'{error,reason}' = 'scenario_refused', 'detail', r);
    r := public.lab_ws_create_workspace('task', 'Incident', 'CR', 'cr.deliverability_recovery', 'seed-y');
    results := results || jsonb_build_object('name','the older create call is refused the same way (trigger)','pass', r#>>'{error,reason}' = 'scenario_refused', 'detail', r);
    r := public.lab_ws_create_in('simulation', 'assessment', 'Formal', 'SA', 'sa.outbound_campaign', 'seed-z');
    results := results || jsonb_build_object('name','an assessment cannot be created outside the Assessment Centre','pass', r#>>'{error,reason}' = 'environment_refused', 'detail', r);
    r := public.lab_ws_create_in('assessment', 'assessment', 'Formal', 'SA', 'sa.outbound_campaign', 'seed-z');
    wa := (r#>>'{workspace,id}')::uuid;
    results := results || jsonb_build_object('name','an assessment workspace is created in the Assessment Centre','pass',
      (r->>'ok')::boolean and (select environment from lab.ws_workspaces where id = wa) = 'assessment', 'detail', r);
    r := public.lab_ws_create_in('simulation', 'task', 'Outbound', 'SA', 'sa.outbound_campaign', 'SEED-0001');
    w := (r#>>'{workspace,id}')::uuid;
    results := results || jsonb_build_object('name','a permitted scenario workspace is created in the Simulation Lab','pass',
      (r->>'ok')::boolean and (select environment from lab.ws_workspaces where id = w) = 'simulation', 'detail', r);

    -- ------------------------------------------------ the guard on save
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','crm','kind','contact','data',
      jsonb_build_object('first','Ada','last','Obi','email','ada.personal99@gmail.com','phone',''))), '[]'::jsonb, w);
    ev := (r#>>'{error,safety_event_id}')::uuid;
    results := results || jsonb_build_object('name','a CRM contact with a personal email is blocked with an explanation','pass',
      r#>>'{error,reason}' = 'blocked_contact' and r#>>'{error,message}' like 'Not saved:%approved fictional business data%' and ev is not null, 'detail', r);
    select count(*) into n from lab.ws_records where workspace_id = w and data->>'first' = 'Ada';
    results := results || jsonb_build_object('name','nothing of the blocked save was written','pass', n = 0);
    select redacted_preview into red from lab.safety_events where id = ev;
    results := results || jsonb_build_object('name','the safety event keeps a redacted preview, never the address','pass',
      red like '%[email removed]%' and red not like '%gmail%' and (select channel from lab.safety_events where id = ev) = 'crm_record', 'detail', red);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','mail','kind','email','data',
      jsonb_build_object('subject','Hi','body','text me on zero eight zero three five five five one two three four'))), '[]'::jsonb, w);
    results := results || jsonb_build_object('name','a disguised phone number in an internal email is blocked','pass',
      r#>>'{error,reason}' = 'blocked_contact' and (select channel from lab.safety_events where id = (r#>>'{error,safety_event_id}')::uuid) = 'internal_email', 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','crm','kind','workflow','data',
      jsonb_build_object('name','Route','steps', jsonb_build_array(jsonb_build_object('type','webhook','url','https://hooks.lumenstack.example/crm','credential','sk_test_lumen_crm_2026'))))), '[]'::jsonb, w);
    results := results || jsonb_build_object('name','a plain-text API key in a workflow step is blocked (use a vault reference)','pass', r#>>'{error,reason}' = 'blocked_contact', 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','crm','kind','workflow','data',
      jsonb_build_object('name','Route','steps', jsonb_build_array(jsonb_build_object('type','webhook','url','https://hooks.lumenstack.example/crm','credential','vault://lumenstack/crm-webhooks'))))), '[]'::jsonb, w);
    results := results || jsonb_build_object('name','a vault reference in a workflow step is saved','pass', (r->>'ok')::boolean, 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','crm','kind','contact','data',
      jsonb_build_object('first','Daniel','last','Reyes','email','daniel.reyes@northwind-logistics.example','phone','+44 20 0000 0101'))), '[]'::jsonb, w);
    results := results || jsonb_build_object('name','fictional directory data is saved normally','pass', (r->>'ok')::boolean, 'detail', r);
    r := public.lab_ws_log(jsonb_build_array(jsonb_build_object('app','chat','type','chat.message','summary','add me on telegram: jdoe_99')), w);
    results := results || jsonb_build_object('name','activity text (team chat) is guarded too','pass', r#>>'{error,reason}' = 'blocked_contact', 'detail', r);
    r := public.lab_guard_check('ai_message', 'my whatsapp is +234 803 555 1234, can you message me?', w, 'assistant');
    results := results || jsonb_build_object('name','an AI assistant message with a phone number is blocked before it is sent','pass',
      r#>>'{error,reason}' = 'blocked_contact' and (select channel from lab.safety_events where id = (r#>>'{error,safety_event_id}')::uuid) = 'ai_message', 'detail', r);
    r := public.lab_guard_check('api_request', '{"contact":{"email":"lead7@meridian-freight.example"}}', w, 'api_console');
    results := results || jsonb_build_object('name','an API request with fictional data passes the check','pass', (r->>'ok')::boolean, 'detail', r);

    -- ------------------------------------------------ approved dataset instance
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','drive','kind','file','data',
      jsonb_build_object('name','Logistics Expo leads.csv','content', E'First name,Last name,Email,Phone\nJoseph,Njoroge,j.njoroge@crestline.example,+254 712 345678\n'))), '[]'::jsonb, w);
    results := results || jsonb_build_object('name','before the dataset is issued, its phone numbers are not approved','pass', r#>>'{error,reason}' = 'blocked_contact', 'detail', r);
    perform set_config('request.jwt.claims', '', true);
    r := public.lab_dataset_register_instance(s1, w, 'test-gen', 'fp-1', 1, array['j.njoroge@crestline.example'], array['712345678']);
    results := results || jsonb_build_object('name','the server registers the issued dataset (service role)','pass', (r->>'ok')::boolean and r#>>'{instance,dataset}' = 'sa.outbound_campaign:leads', 'detail', r);
    r := public.lab_dataset_register_instance(s2, w, 'test-gen', 'fp-x', 1, array[]::text[], array[]::text[]);
    results := results || jsonb_build_object('name','a dataset cannot be registered against another student''s workspace','pass', r#>>'{error,reason}' = 'not_found', 'detail', r);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s1, 'role', 'authenticated')::text, true);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','drive','kind','file','data',
      jsonb_build_object('name','Logistics Expo leads.csv','content', E'First name,Last name,Email,Phone\nJoseph,Njoroge,j.njoroge@crestline.example,+254 712 345678\n'))), '[]'::jsonb, w);
    results := results || jsonb_build_object('name','the approved dataset file is accepted once issued','pass', (r->>'ok')::boolean, 'detail', r);
    r := public.lab_ws_save(jsonb_build_array(jsonb_build_object('app','crm','kind','contact','data',
      jsonb_build_object('first','Joseph','last','Njoroge','email','j.njoroge@crestline.example','phone','0712 345 678'))), '[]'::jsonb, w);
    results := results || jsonb_build_object('name','a dataset phone in another format is accepted (cleaning is a permitted transformation)','pass', (r->>'ok')::boolean, 'detail', r);
    r := public.lab_dataset_import(w, 'Logistics Expo leads.csv', 'fp-1', array['j.njoroge@crestline.example'], array['712345678']);
    results := results || jsonb_build_object('name','an import of the approved file is recorded as approved','pass', r->>'matched' = 'approved', 'detail', r);
    r := public.lab_dataset_import(w, 'extra.csv', 'fp-2', array['j.njoroge@crestline.example', 'someone@else.example'], array[]::text[]);
    results := results || jsonb_build_object('name','an import with records outside the dataset is recorded as partly unapproved','pass', r->>'matched' = 'partly_unapproved' and (r->>'unknown_rows')::int = 1, 'detail', r);
    r := public.lab_dataset_instance(w);
    results := results || jsonb_build_object('name','the student sees the issued dataset and import history, not the contact lists','pass',
      r#>>'{instance,fingerprint}' = 'fp-1' and jsonb_array_length(r#>'{instance,imports}') = 2 and not (r->'instance' ? 'emails'), 'detail', r);

    -- ------------------------------------------------ backstop trigger
    begin
      insert into lab.ws_records (owner_id, workspace_id, app, kind, data) values (s1, w, 'crm', 'note', '{"body":"call 08035551234"}');
      results := results || jsonb_build_object('name','a direct insert with a phone number is refused by the backstop trigger','pass', false);
    exception when sqlstate 'P0001' then
      results := results || jsonb_build_object('name','a direct insert with a phone number is refused by the backstop trigger','pass', sqlerrm = 'blocked_contact');
    end;

    -- ------------------------------------------------ moderation
    r := public.lab_admin_safety_queue('open', 50);
    results := results || jsonb_build_object('name','a student cannot open the moderation queue','pass', r#>>'{error,reason}' = 'forbidden');
    r := public.lab_my_safety_events();
    results := results || jsonb_build_object('name','a student sees their own events (redacted)','pass', jsonb_array_length(r->'events') >= 6
      and not exists (select 1 from jsonb_array_elements(r->'events') e where e->>'redacted_preview' ~ 'gmail|5551234|jdoe'), 'detail', r);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s2, 'role', 'authenticated')::text, true);
    r := public.lab_my_safety_events();
    results := results || jsonb_build_object('name','another student sees none of them','pass', jsonb_array_length(r->'events') = 0);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_admin_safety_queue('open', 100);
    results := results || jsonb_build_object('name','the administrator queue lists the events with student, context and redacted preview','pass',
      exists (select 1 from jsonb_array_elements(r->'events') e where (e->>'id')::uuid = ev and e->>'email' like 'safetytest-%' and e ? 'context' and e->>'redacted_preview' like '%[email removed]%'), 'detail', r->'counts');
    r := public.lab_admin_safety_review(ev, 'false_positive', 'Test: reviewed');
    results := results || jsonb_build_object('name','the administrator can mark a false positive; the decision is stored and audited','pass',
      (r->>'ok')::boolean and (select status from lab.safety_events where id = ev) = 'false_positive'
      and exists (select 1 from lab.audit_logs where action = 'safety.review' and target = ev::text), 'detail', r);
    r := public.lab_admin_datasets();
    results := results || jsonb_build_object('name','the administrator sees the dataset registry with versions, instances and imports','pass',
      exists (select 1 from jsonb_array_elements(r->'datasets') d where d->>'key' = 'sa.outbound_campaign:leads' and (d->>'instances')::int >= 1 and (d->>'unapproved_imports')::int >= 1), 'detail', r);
    r := public.lab_env_access();
    results := results || jsonb_build_object('name','administrators can enter every environment for testing, including the planned Project Lab','pass',
      not exists (select 1 from jsonb_array_elements(r->'environments') e where not (e->>'allowed')::boolean), 'detail', r);

    perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'P0001', message = 'safety_suite_rollback';
  exception when others then
    if sqlerrm <> 'safety_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into safety_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from safety_test_results order by n;
