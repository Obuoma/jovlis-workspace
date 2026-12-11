-- JOVLIS Simulation Lab: database test suite (DEV ONLY).
-- Everything runs inside a sub-transaction that is rolled back at the end, so a run leaves no data behind.
-- Results are returned as rows: test name, pass, detail.
create temp table lab_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare
  results jsonb := '[]';
  a uuid := gen_random_uuid();   -- CRM Starter student (the 1F journey)
  b uuid := gen_random_uuid();   -- second CRM Starter student (isolation)
  nosub uuid := gen_random_uuid();
  va uuid := gen_random_uuid();  -- VA Starter (not enrolled in CRM)
  mx uuid := gen_random_uuid();  -- Mastery, no lessons completed
  adm uuid := gen_random_uuid();
  r jsonb; s jsonb; c jsonb; sid uuid; sid2 uuid; cid uuid; ws_b uuid; v_count int; fx uuid; dr uuid;
  pre_audit int;
begin
  begin -- everything below is rolled back by the final raise
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
    select '00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'test-' || u || '@jovlis-dev.example', '', now(), now()
    from unnest(array[a, b, nosub, va, mx, adm]) u;
    insert into lab.user_roles values (adm, 'admin');
    perform lab_private.apply_billing_event('mock', 'test-a-' || a, 'subscription.created', jsonb_build_object('user_id', a, 'subscription_ref', 'test-a-' || a, 'plan', 'starter', 'programmes', jsonb_build_array('CR')));
    perform lab_private.apply_billing_event('mock', 'test-b-' || b, 'subscription.created', jsonb_build_object('user_id', b, 'subscription_ref', 'test-b-' || b, 'plan', 'starter', 'programmes', jsonb_build_array('CR')));
    perform lab_private.apply_billing_event('mock', 'test-va-' || va, 'subscription.created', jsonb_build_object('user_id', va, 'subscription_ref', 'test-va-' || va, 'plan', 'starter', 'programmes', jsonb_build_array('VA')));
    perform lab_private.apply_billing_event('mock', 'test-mx-' || mx, 'subscription.created', jsonb_build_object('user_id', mx, 'subscription_ref', 'test-mx-' || mx, 'plan', 'mastery', 'interval', 'year', 'programmes', '[]'::jsonb));
    select id into fx from lab_registry.curriculum_versions where state = 'published';
    select id into dr from lab_registry.curriculum_versions where not is_test_fixture;

    -- ---------------------------------------------------------------- access control on the API surface
    results := results || jsonb_build_object('name','anon cannot execute lab RPCs','pass', not has_function_privilege('anon','public.lab_start_practice(text,text)','execute') and not has_function_privilege('anon','public.lab_crm_create_contact(uuid,text,text,text,text,text,text)','execute'));
    results := results || jsonb_build_object('name','authenticated can execute lab RPCs','pass', has_function_privilege('authenticated','public.lab_start_practice(text,text)','execute'));
    results := results || jsonb_build_object('name','API roles have no access to lab schemas','pass', not has_schema_privilege('anon','lab','usage') and not has_schema_privilege('authenticated','lab','usage') and not has_schema_privilege('authenticated','lab_private','usage') and not has_schema_privilege('authenticated','lab_registry','usage'));
    results := results || jsonb_build_object('name','students cannot call private helpers (billing, authorize)','pass', not has_function_privilege('authenticated','lab_private.apply_billing_event(text,text,text,jsonb)','execute') and not has_function_privilege('authenticated','lab_private.authorize(uuid,text,uuid)','execute'));
    select count(*) into v_count from pg_tables where schemaname in ('lab','lab_registry','lab_private') and not rowsecurity;
    results := results || jsonb_build_object('name','RLS enabled on every lab table','pass', v_count = 0, 'detail', v_count);

    -- ---------------------------------------------------------------- authorisation reasons
    perform set_config('request.jwt.claims', '{}', true);
    r := public.lab_start_practice('crm.contact_types.v1', 'guided');
    results := results || jsonb_build_object('name','not signed in is denied','pass', r#>>'{error,reason}' = 'not_signed_in', 'detail', r);

    r := lab_private.authorize(a, 'no.such.feature', null);
    results := results || jsonb_build_object('name','unknown feature is denied','pass', r->>'reason' = 'unknown_feature');

    perform set_config('request.jwt.claims', jsonb_build_object('sub', nosub, 'role', 'authenticated')::text, true);
    r := public.lab_start_practice('crm.contact_types.v1', 'guided');
    results := results || jsonb_build_object('name','no subscription is denied','pass', r#>>'{error,reason}' = 'subscription_inactive', 'detail', r);

    perform set_config('request.jwt.claims', jsonb_build_object('sub', va, 'role', 'authenticated')::text, true);
    r := public.lab_start_practice('crm.contact_types.v1', 'guided');
    results := results || jsonb_build_object('name','student not enrolled in CRM is denied','pass', r#>>'{error,reason}' = 'not_enrolled', 'detail', r);
    r := lab_private.authorize(va, 'mail.va_m1_l1.practice', null);
    results := results || jsonb_build_object('name','feature with no published lesson is denied','pass', r->>'reason' = 'feature_not_mapped');

    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_start_practice('crm.contact_types.v1', 'guided');
    results := results || jsonb_build_object('name','practice locked until the authorising lesson is complete','pass', r#>>'{error,reason}' = 'lesson_incomplete' and r#>>'{error,required_lesson,id}' = 'crm-operations-m1-l4', 'detail', r);
    select count(*) into v_count from lab.audit_logs where actor_id = a and allowed = false and action = 'authorize';
    results := results || jsonb_build_object('name','denials are written to the audit log','pass', v_count >= 1, 'detail', v_count);

    perform set_config('request.jwt.claims', jsonb_build_object('sub', mx, 'role', 'authenticated')::text, true);
    r := public.lab_start_practice('crm.contact_types.v1', 'guided');
    results := results || jsonb_build_object('name','Mastery plan does not auto-unlock practice features','pass', r#>>'{error,reason}' = 'lesson_incomplete', 'detail', r);

    -- level_too_low: temporarily map crm.contacts only to a Level 2 lesson in the fixture (rolled back)
    insert into lab_registry.lessons (version_id, lesson_id, programme_code, level, module_no, position, title, application_key)
    values (fx, 'test-l2-lesson', 'CR', 2, 6, 1, 'Test level 2 lesson', 'crm');
    insert into lab_registry.features (key, application_key) values ('test.level2.feature', 'crm');
    insert into lab_registry.lesson_permissions values (fx, 'test-l2-lesson', 'test.level2.feature');
    r := lab_private.authorize(a, 'test.level2.feature', null);
    results := results || jsonb_build_object('name','Starter cannot use a Level 2 feature (upgrade suggested)','pass', r->>'reason' = 'level_too_low' and r->>'upgrade_plan' = 'professional', 'detail', r);

    -- ---------------------------------------------------------------- lesson completion rules
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_complete_lesson('crm-operations-m1-l4');
    results := results || jsonb_build_object('name','lesson cannot be completed before its prerequisites','pass', r#>>'{error,reason}' = 'prerequisites_missing', 'detail', r);
    r := public.lab_complete_lesson('crm-operations-m6-l1');
    results := results || jsonb_build_object('name','lesson outside the published version is rejected','pass', r#>>'{error,reason}' = 'not_found');
    perform public.lab_complete_lesson('crm-operations-m1-l1');
    perform public.lab_complete_lesson('crm-operations-m1-l2');
    perform public.lab_complete_lesson('crm-operations-m1-l3');
    r := public.lab_complete_lesson('crm-operations-m1-l4');
    results := results || jsonb_build_object('name','lessons complete in prerequisite order','pass', (r->>'ok')::boolean, 'detail', r);

    -- ---------------------------------------------------------------- 1F journey (guided)
    r := public.lab_start_practice('crm.contact_types.v1', 'guided');
    sid := (r->>'session_id')::uuid;
    results := results || jsonb_build_object('name','1F: authorised student opens the CRM practice exercise','pass', (r->>'ok')::boolean and sid is not null, 'detail', r - 'instructions');
    select count(*) into v_count from lab.lesson_progress where user_id = a;
    results := results || jsonb_build_object('name','opening practice never auto-completes lessons','pass', v_count = 4, 'detail', v_count);

    r := public.lab_crm_create_contact(sid, 'Tunde', 'Bakare', 'tunde@gmail.com', 'lead');
    results := results || jsonb_build_object('name','real-looking email domains are refused','pass', r#>>'{error,reason}' = 'invalid_email');
    r := public.lab_crm_create_contact(sid, 'Tunde', 'Bakare', 'tunde.1@solacefoods.example', 'lead', 'website form', 'req-1');
    cid := (r#>>'{contact,id}')::uuid;
    results := results || jsonb_build_object('name','1F: student creates a synthetic contact','pass', (r->>'ok')::boolean and cid is not null, 'detail', r);
    r := public.lab_crm_create_contact(sid, 'Tunde', 'Bakare', 'tunde.1@solacefoods.example', 'lead');
    results := results || jsonb_build_object('name','duplicate contact email is refused','pass', r#>>'{error,reason}' = 'duplicate_email');
    r := public.lab_crm_update_contact(cid, 99, 'prospect');
    results := results || jsonb_build_object('name','stale edits are refused (optimistic locking)','pass', r#>>'{error,reason}' = 'version_conflict');
    r := public.lab_crm_update_contact(cid, 1, 'prospect', 'Discovery call booked for Tuesday.');
    results := results || jsonb_build_object('name','1F: student updates the contact record','pass', (r->>'ok')::boolean and r#>>'{contact,lifecycle_stage}' = 'prospect' and (r#>>'{contact,version}')::int = 2, 'detail', r);
    select count(*) into v_count from lab.domain_events where actor_id = a and event_type in ('contact.created','contact.updated');
    results := results || jsonb_build_object('name','contact changes emit domain events','pass', v_count = 2, 'detail', v_count);

    r := public.lab_submit_practice(sid);
    results := results || jsonb_build_object('name','1F: submission passes and awards the provisional competency','pass', (r->>'passed')::boolean and (r#>>'{competency,newly_achieved}')::boolean and (r#>>'{competency,provisional}')::boolean, 'detail', r);
    r := public.lab_submit_practice(sid);
    results := results || jsonb_build_object('name','an attempt cannot be submitted twice','pass', r#>>'{error,reason}' = 'session_closed');

    -- failing attempt: no lifecycle update
    r := public.lab_start_practice('crm.contact_types.v1', 'guided'); sid2 := (r->>'session_id')::uuid;
    perform public.lab_crm_create_contact(sid2, 'Ama', 'Owusu', 'ama.2@kestrel.example', 'lead');
    r := public.lab_submit_practice(sid2);
    results := results || jsonb_build_object('name','incomplete work fails with specific feedback','pass', not (r->>'passed')::boolean and exists (select 1 from jsonb_array_elements(r->'checks') e where e->>'id' = 'lifecycle_update' and not (e->>'passed')::boolean), 'detail', r->'checks');

    -- free practice gives feedback but no competency
    select count(*) into pre_audit from lab.student_competencies where user_id = a;
    r := public.lab_start_practice('crm.contact_types.v1', 'free'); sid2 := (r->>'session_id')::uuid;
    c := public.lab_crm_create_contact(sid2, 'Eleanor', 'Hughes', 'eleanor.3@northgate.example', 'lead');
    perform public.lab_crm_update_contact((c#>>'{contact,id}')::uuid, 1, 'customer');
    r := public.lab_submit_practice(sid2);
    select count(*) into v_count from lab.student_competencies where user_id = a;
    results := results || jsonb_build_object('name','Free Practice never changes competencies','pass', (r->>'passed')::boolean and r->'competency' = 'null'::jsonb and v_count = pre_audit, 'detail', r - 'checks');

    -- reset removes the attempt's records
    r := public.lab_start_practice('crm.contact_types.v1', 'guided'); sid2 := (r->>'session_id')::uuid;
    perform public.lab_crm_create_contact(sid2, 'Brian', 'Otieno', 'brian.4@meridianhealth.example', 'lead');
    r := public.lab_reset_practice(sid2);
    results := results || jsonb_build_object('name','reset clears the attempt without penalty','pass', (r->>'removed_contacts')::int = 1);

    -- ---------------------------------------------------------------- cross-student isolation
    perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.lab_crm_update_contact(cid, 2, 'customer');
    results := results || jsonb_build_object('name','another student cannot edit my contact','pass', r#>>'{error,reason}' = 'not_found');
    r := public.lab_submit_practice(sid);
    results := results || jsonb_build_object('name','another student cannot use my practice session','pass', r#>>'{error,reason}' = 'session_forbidden');
    r := public.lab_crm_create_contact(sid, 'X', 'Y', 'x@harbourline.example', 'lead');
    results := results || jsonb_build_object('name','another student cannot add contacts to my session','pass', r#>>'{error,reason}' = 'session_forbidden');
    r := public.lab_crm_list_contacts(null);
    results := results || jsonb_build_object('name','another student sees none of my contacts','pass', coalesce(jsonb_array_length(r->'contacts'), 0) = 0 or r#>>'{error,reason}' = 'locked', 'detail', r);
    select count(*) into v_count from lab.audit_logs where actor_id = b and allowed = false;
    results := results || jsonb_build_object('name','cross-student attempts are audited','pass', v_count >= 3, 'detail', v_count);
    insert into lab.lesson_progress (user_id, lesson_id) select b, lesson_id from lab.lesson_progress where user_id = a;
    ws_b := lab_private.personal_workspace(b);
    r := lab_private.authorize(b, 'crm.contacts', (select id from lab.workspaces where owner_id = a and kind = 'personal'));
    results := results || jsonb_build_object('name','workspace membership is enforced','pass', r->>'reason' = 'workspace_forbidden');
    r := lab_private.authorize(b, 'crm.contacts', ws_b);
    results := results || jsonb_build_object('name','own workspace is allowed once lessons are complete','pass', (r->>'allowed')::boolean);

    update lab_registry.features set required_competency = 'cr.contact_types' where key = 'crm.contacts';
    r := lab_private.authorize(b, 'crm.contacts', ws_b);
    results := results || jsonb_build_object('name','required competency is enforced','pass', r->>'reason' = 'competency_missing');
    update lab_registry.features set required_competency = null where key = 'crm.contacts';

    -- ---------------------------------------------------------------- curriculum lifecycle
    r := public.lab_admin_set_curriculum_state(dr, 'under_review');
    results := results || jsonb_build_object('name','students cannot change curriculum state','pass', r#>>'{error,reason}' = 'not_admin');
    perform set_config('request.jwt.claims', jsonb_build_object('sub', adm, 'role', 'authenticated')::text, true);
    r := public.lab_admin_set_curriculum_state(dr, 'published');
    results := results || jsonb_build_object('name','draft cannot jump straight to published','pass', r#>>'{error,reason}' = 'invalid_transition');
    perform public.lab_admin_set_curriculum_state(dr, 'under_review');
    perform public.lab_admin_set_curriculum_state(dr, 'approved');
    r := public.lab_admin_set_curriculum_state(dr, 'published');
    results := results || jsonb_build_object('name','unreviewed curriculum cannot be published','pass', r#>>'{error,reason}' = 'review_pending' and (r#>>'{error,pending_review}')::int = 625, 'detail', r);

    -- ---------------------------------------------------------------- billing adapter
    r := lab_private.apply_billing_event('mock', 'test-a-' || a, 'subscription.created', '{}');
    results := results || jsonb_build_object('name','billing events are idempotent','pass', (r->>'duplicate')::boolean);
    perform lab_private.apply_billing_event('mock', 'test-fail-' || a, 'invoice.payment_failed', jsonb_build_object('user_id', a, 'subscription_ref', 'test-a-' || a));
    results := results || jsonb_build_object('name','failed payment keeps access during the grace period','pass', exists (select 1 from lab_private.entitlements(a)) and (select status from lab.subscriptions where provider_ref = 'test-a-' || a) = 'past_due');
    perform lab_private.apply_billing_event('mock', 'test-paid-' || a, 'invoice.paid', jsonb_build_object('user_id', a, 'subscription_ref', 'test-a-' || a));
    results := results || jsonb_build_object('name','payment after failure restores active status','pass', (select status from lab.subscriptions where provider_ref = 'test-a-' || a) = 'active');
    perform lab_private.apply_billing_event('mock', 'test-up-' || a, 'subscription.plan_changed', jsonb_build_object('user_id', a, 'subscription_ref', 'test-a-' || a, 'plan', 'professional'));
    results := results || jsonb_build_object('name','upgrade raises the level ceiling','pass', (select max_level from lab_private.entitlements(a) where programme_code = 'CR') = 2);
    perform lab_private.apply_billing_event('mock', 'test-cancel-' || a, 'subscription.cancelled', jsonb_build_object('user_id', a, 'subscription_ref', 'test-a-' || a));
    results := results || jsonb_build_object('name','cancelled plan keeps access until the period ends','pass', exists (select 1 from lab_private.entitlements(a)));
    perform lab_private.apply_billing_event('mock', 'test-exp-' || a, 'subscription.expired', jsonb_build_object('user_id', a, 'subscription_ref', 'test-a-' || a));
    r := lab_private.authorize(a, 'crm.contacts', null);
    results := results || jsonb_build_object('name','expired plan removes access, progress is kept','pass', r->>'reason' = 'subscription_inactive' and (select count(*) from lab.lesson_progress where user_id = a) = 4);
    insert into lab.legacy_entitlements (user_id, programme_code, max_level, source) values (a, 'CR', 1, 'legacy-starter');
    r := lab_private.authorize(a, 'crm.contacts', null);
    results := results || jsonb_build_object('name','legacy one-time entitlement still grants access','pass', (r->>'allowed')::boolean);
    select count(*) into v_count from lab.billing_events where provider_event_id like 'test-%' and user_id = a;
    results := results || jsonb_build_object('name','billing history is append-only and complete','pass', v_count = 6 and not has_table_privilege('authenticated','lab.billing_events','delete'), 'detail', v_count);

    -- ---------------------------------------------------------------- preferences
    perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.lab_set_preferences('{"theme":"dark","contextPanelWidth":999,"evil":"<script>","mode":"working"}');
    results := results || jsonb_build_object('name','preferences keep only known keys and safe values','pass', r->>'theme' = 'dark' and (r->>'contextPanelWidth')::numeric = 340 and not (r ? 'evil') and r->>'mode' = 'working', 'detail', r);

    -- dashboard shows only real data for this student
    r := public.lab_dashboard();
    results := results || jsonb_build_object('name','dashboard reports this student''s real progress','pass', (r->>'ok')::boolean and jsonb_array_length(r->'completed_lessons') = 4);

    raise exception using errcode = 'P0001', message = 'lab_suite_rollback';
  exception when others then
    if sqlerrm <> 'lab_suite_rollback' then
      results := results || jsonb_build_object('name','suite aborted with an error','pass', false, 'detail', sqlerrm);
    end if;
  end;
  insert into lab_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from lab_test_results order by n;
