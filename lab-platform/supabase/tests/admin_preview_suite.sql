-- JOVLIS Administrator Preview: database test suite (DEV ONLY). Synthetic users; rolled back at the end.
create temp table ap_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  a uuid := gen_random_uuid();   -- synthetic administrator
  s uuid := gen_random_uuid();   -- synthetic student
  r jsonb; d jsonb; v int; v_txt text;
  as_user text;
begin
  begin
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'aptest-' || u || '@jovlis-dev.example', '', now(), now()
    from unnest(array[a, s]) u;
    insert into lab.user_roles (user_id, role) values (a, 'admin'), (s, 'student');

    -- ------------------------------------------------ privileges
    results := results || jsonb_build_object('name','anon cannot call the preview RPCs','pass',
      not has_function_privilege('anon','public.lab_admin_set_preview(text,text,text[])','execute')
      and not has_function_privilege('anon','public.lab_admin_preview_status()','execute'));
    results := results || jsonb_build_object('name','signed-in users cannot read the preview table or the private helper','pass',
      not has_table_privilege('authenticated','lab.admin_preview','select')
      and not has_function_privilege('authenticated','lab_private.preview(uuid)','execute'));

    -- ------------------------------------------------ a student
    perform set_config('request.jwt.claims', jsonb_build_object('sub', s, 'role', 'authenticated')::text, true);
    r := public.lab_admin_set_preview('admin');
    results := results || jsonb_build_object('name','a student cannot switch on administrator preview','pass', r#>>'{error,reason}' = 'forbidden', 'detail', r);
    results := results || jsonb_build_object('name','a student cannot set a package preview','pass',
      public.lab_admin_set_preview('student','mastery','{}')#>>'{error,reason}' = 'forbidden');
    r := public.lab_admin_preview_status();
    results := results || jsonb_build_object('name','status tells a student they are not an administrator','pass', (r->>'is_admin')::boolean = false and r->'preview' = 'null'::jsonb, 'detail', r);
    results := results || jsonb_build_object('name','the refused attempt is audited','pass',
      exists (select 1 from lab.audit_logs where actor_id = s and action = 'admin_preview' and not allowed));
    results := results || jsonb_build_object('name','the student is still locked out','pass',
      not (lab_private.authorize(s, 'crm.contacts')->>'allowed')::boolean);

    -- ------------------------------------------------ an administrator
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    d := lab_private.authorize(a, 'crm.contacts');
    results := results || jsonb_build_object('name','without preview an administrator gets ordinary student rules','pass', not (d->>'allowed')::boolean, 'detail', d);

    r := public.lab_admin_set_preview('admin');
    results := results || jsonb_build_object('name','an administrator can switch on administrator preview','pass', r#>>'{preview,mode}' = 'admin', 'detail', r);
    d := lab_private.authorize(a, 'crm.contacts');
    results := results || jsonb_build_object('name','administrator preview opens the CRM without lessons or a plan','pass',
      (d->>'allowed')::boolean and d->>'unlocked_by' = 'admin_preview', 'detail', d);
    select count(*) into v from lab_private.entitlements(a) where max_level = 5;
    results := results || jsonb_build_object('name','administrator preview reaches all five programmes at Level 5','pass', v = 5, 'detail', v);
    d := lab_private.authorize(a, 'crm.contacts', gen_random_uuid());
    results := results || jsonb_build_object('name','administrator preview never bypasses workspace membership','pass', d->>'reason' = 'workspace_forbidden', 'detail', d);
    d := lab_private.authorize(a, 'no.such.feature');
    results := results || jsonb_build_object('name','administrator preview cannot open features that are not in the registry','pass', d->>'reason' = 'unknown_feature');
    r := public.lab_curriculum('CR');
    select count(*) into v from jsonb_path_query(r, '$.levels[*].modules[*].lessons[*] ? (@.state == "locked")');
    results := results || jsonb_build_object('name','the learning path shows nothing locked in administrator preview','pass', (r->>'ok')::boolean and (r->>'max_level')::int = 5 and v = 0, 'detail', jsonb_build_object('locked', v));
    results := results || jsonb_build_object('name','preview marks no lesson complete for the administrator','pass',
      not exists (select 1 from lab.lesson_progress where user_id = a));
    results := results || jsonb_build_object('name','the student next door is unaffected','pass',
      not exists (select 1 from lab_private.entitlements(s)) and not (lab_private.authorize(s, 'crm.contacts')->>'allowed')::boolean);

    -- ------------------------------------------------ student experience
    r := public.lab_admin_set_preview('student', 'starter', array['VA']);
    d := lab_private.authorize(a, 'crm.contacts');
    results := results || jsonb_build_object('name','Starter with Virtual Assistance: the CRM is not in the package','pass', d->>'reason' = 'not_enrolled', 'detail', d);
    select string_agg(programme_code || ':' || max_level, ',') into v_txt from lab_private.entitlements(a);
    results := results || jsonb_build_object('name','Starter previews exactly one programme at Level 1','pass', v_txt = 'VA:1', 'detail', v_txt);
    r := public.lab_admin_set_preview('student', 'starter', array['CR','AI']);
    select string_agg(programme_code, ',') into v_txt from lab_private.entitlements(a);
    results := results || jsonb_build_object('name','extra programmes beyond the package allowance are ignored','pass', v_txt = 'CR', 'detail', v_txt);
    d := lab_private.authorize(a, 'crm.contacts');
    results := results || jsonb_build_object('name','Starter with CRM: the student must still complete the lesson','pass', d->>'reason' = 'lesson_incomplete', 'detail', d);
    r := public.lab_admin_set_preview('student', 'mastery');
    select count(*) into v from lab_private.entitlements(a) where max_level = 5;
    results := results || jsonb_build_object('name','Mastery previews all five programmes at Level 5','pass', v = 5, 'detail', v);
    results := results || jsonb_build_object('name','a programme list is required for single-programme packages','pass',
      public.lab_admin_set_preview('student', 'starter')#>>'{error,reason}' = 'programmes_required');
    results := results || jsonb_build_object('name','unknown packages are refused','pass',
      public.lab_admin_set_preview('student', 'platinum', array['CR'])#>>'{error,reason}' = 'invalid_plan');
    results := results || jsonb_build_object('name','unknown programmes are refused','pass',
      public.lab_admin_set_preview('student', 'starter', array['XX'])#>>'{error,reason}' = 'invalid_programme');
    results := results || jsonb_build_object('name','package preview never creates a subscription','pass',
      not exists (select 1 from lab.subscriptions where user_id = a));

    -- ------------------------------------------------ switching off, expiry, role removal
    r := public.lab_admin_set_preview('off');
    results := results || jsonb_build_object('name','switching off returns the administrator to their real access','pass',
      r->'preview' = 'null'::jsonb and not exists (select 1 from lab_private.entitlements(a)), 'detail', r);
    perform public.lab_admin_set_preview('admin');
    update lab.admin_preview set expires_at = now() - interval '1 minute' where user_id = a;
    results := results || jsonb_build_object('name','an expired preview grants nothing','pass',
      not (lab_private.authorize(a, 'crm.contacts')->>'allowed')::boolean);
    perform public.lab_admin_set_preview('admin');
    update lab.user_roles set role = 'student' where user_id = a and role = 'admin';
    results := results || jsonb_build_object('name','losing the administrator role ends the preview at once','pass',
      not (lab_private.authorize(a, 'crm.contacts')->>'allowed')::boolean);
    results := results || jsonb_build_object('name','every change is audited','pass',
      (select count(*) from lab.audit_logs where actor_id = a and action = 'admin_preview' and allowed) >= 6);

    perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'P0001', message = 'ap_suite_rollback';
  exception when others then
    if sqlerrm <> 'ap_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into ap_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from ap_test_results order by n;
