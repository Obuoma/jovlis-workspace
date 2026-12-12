-- JOVLIS Simulation Lab: entitlement engine, curriculum lifecycle, workspaces, events,
-- practice sessions, CRM practice app (Phase 1F) and mock billing adapter.
-- Every function: SECURITY DEFINER, empty search_path, fully qualified names.

-- ---------------------------------------------------------------- helpers
create or replace function lab_private.setting_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::int from lab_private.settings where key = p_key), p_default);
$$;

create or replace function lab_private.has_role(p_uid uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from lab.user_roles where user_id = p_uid and role = p_role);
$$;

create or replace function lab_private.published_version() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from lab_registry.curriculum_versions where state = 'published' limit 1;
$$;

create or replace function lab_private.audit(p_actor uuid, p_action text, p_target text, p_allowed boolean, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into lab.audit_logs (actor_id, action, target, allowed, detail) values (p_actor, p_action, p_target, p_allowed, p_detail);
$$;

create or replace function lab_private.emit(p_ws uuid, p_type text, p_actor uuid, p_key text, p_payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into lab.domain_events (workspace_id, event_type, actor_id, idempotency_key, payload)
  values (p_ws, p_type, p_actor, p_key, p_payload)
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  return v_id; -- null when the event was a duplicate
end $$;

-- ---------------------------------------------------------------- entitlements
-- Programmes and maximum level a student may access right now, from subscriptions and legacy grants.
create or replace function lab_private.entitlements(p_uid uuid)
returns table (programme_code text, max_level int, source text)
language sql stable security definer set search_path = '' as $$
  with grace as (select make_interval(days => lab_private.setting_int('past_due_grace_days', 7)) g),
  live as (
    select s.*, p.max_level, p.programme_allowance
    from lab.subscriptions s
    join lab_registry.plans p on p.code = s.plan_code
    cross join grace
    where s.user_id = p_uid
      and (
        (s.status in ('active','trialing') and now() <= s.current_period_end + grace.g)
        or (s.status = 'past_due' and now() <= coalesce(s.grace_until, s.current_period_end + grace.g))
        or (s.status = 'cancelled' and now() <= s.current_period_end)
      )
  ),
  rows as (
    -- an allowance of 5 covers every programme; otherwise only the programmes chosen
    select pr.code as programme_code, l.max_level, 'subscription:' || l.plan_code as source
    from live l join lab_registry.programmes pr on l.programme_allowance >= 5
    union all
    select sp.programme_code, l.max_level, 'subscription:' || l.plan_code
    from live l join lab.subscription_programmes sp on sp.subscription_id = l.id
    where l.programme_allowance < 5
    union all
    select le.programme_code, le.max_level, 'legacy:' || le.source
    from lab.legacy_entitlements le
    where le.user_id = p_uid and (le.valid_until is null or now() <= le.valid_until)
  )
  select programme_code, max(max_level), string_agg(distinct source, ',')
  from rows group by programme_code;
$$;

-- The single decision point for every protected operation (plan section 6).
create or replace function lab_private.authorize(p_uid uuid, p_feature text, p_workspace uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_version uuid := lab_private.published_version();
  v_feature lab_registry.features;
  v_has_ent boolean;
  v_cand record;
  v_plan text;
begin
  if p_uid is null then
    return jsonb_build_object('allowed', false, 'reason', 'not_signed_in', 'message', 'Sign in to use the Simulation Lab.');
  end if;
  select * into v_feature from lab_registry.features where key = p_feature;
  if v_feature.key is null then
    return jsonb_build_object('allowed', false, 'reason', 'unknown_feature', 'message', 'This feature is not in the application registry.');
  end if;
  if v_version is null then
    return jsonb_build_object('allowed', false, 'reason', 'no_published_curriculum', 'message', 'No curriculum version has been published yet.');
  end if;

  select exists (select 1 from lab_private.entitlements(p_uid)) into v_has_ent;
  if not v_has_ent then
    return jsonb_build_object('allowed', false, 'reason', 'subscription_inactive', 'message', 'Your subscription is not active. Reactivate it to keep practising.');
  end if;

  -- Lessons in the published version that grant this feature
  if not exists (select 1 from lab_registry.lesson_permissions lp where lp.version_id = v_version and lp.feature_key = p_feature) then
    return jsonb_build_object('allowed', false, 'reason', 'feature_not_mapped', 'message', 'This feature is not unlocked by any published lesson yet.');
  end if;

  if not exists (
    select 1 from lab_registry.lesson_permissions lp
    join lab_registry.lessons l on l.version_id = lp.version_id and l.lesson_id = lp.lesson_id
    join lab_private.entitlements(p_uid) e on e.programme_code = l.programme_code
    where lp.version_id = v_version and lp.feature_key = p_feature
  ) then
    return jsonb_build_object('allowed', false, 'reason', 'not_enrolled',
      'message', 'This feature belongs to a programme you are not enrolled in.',
      'programmes', (select jsonb_agg(distinct l.programme_code) from lab_registry.lesson_permissions lp join lab_registry.lessons l using (version_id, lesson_id) where lp.version_id = v_version and lp.feature_key = p_feature));
  end if;

  if not exists (
    select 1 from lab_registry.lesson_permissions lp
    join lab_registry.lessons l on l.version_id = lp.version_id and l.lesson_id = lp.lesson_id
    join lab_private.entitlements(p_uid) e on e.programme_code = l.programme_code and l.level <= e.max_level
    where lp.version_id = v_version and lp.feature_key = p_feature
  ) then
    select l.level, l.programme_code into v_cand
    from lab_registry.lesson_permissions lp
    join lab_registry.lessons l on l.version_id = lp.version_id and l.lesson_id = lp.lesson_id
    join lab_private.entitlements(p_uid) e on e.programme_code = l.programme_code
    where lp.version_id = v_version and lp.feature_key = p_feature
    order by l.level limit 1;
    select code into v_plan from lab_registry.plans where not is_legacy and active and max_level >= v_cand.level order by max_level limit 1;
    return jsonb_build_object('allowed', false, 'reason', 'level_too_low',
      'message', format('This feature opens at Level %s (%s).', v_cand.level, (select name from lab_registry.levels where level = v_cand.level)),
      'required_level', v_cand.level, 'upgrade_plan', v_plan);
  end if;

  select l.lesson_id, l.title, l.level, l.module_no, l.position, l.programme_code into v_cand
  from lab_registry.lesson_permissions lp
  join lab_registry.lessons l on l.version_id = lp.version_id and l.lesson_id = lp.lesson_id
  join lab_private.entitlements(p_uid) e on e.programme_code = l.programme_code and l.level <= e.max_level
  left join lab.lesson_progress pg on pg.user_id = p_uid and pg.lesson_id = l.lesson_id
  where lp.version_id = v_version and lp.feature_key = p_feature
  order by (pg.lesson_id is not null) desc, l.level, l.module_no, l.position
  limit 1;
  if not exists (select 1 from lab.lesson_progress where user_id = p_uid and lesson_id = v_cand.lesson_id) then
    return jsonb_build_object('allowed', false, 'reason', 'lesson_incomplete',
      'message', format('Complete "%s" to unlock this feature.', v_cand.title),
      'required_lesson', jsonb_build_object('id', v_cand.lesson_id, 'title', v_cand.title, 'level', v_cand.level, 'module', v_cand.module_no, 'position', v_cand.position));
  end if;

  if v_feature.required_competency is not null and not exists (
    select 1 from lab.student_competencies where user_id = p_uid and competency_key = v_feature.required_competency) then
    return jsonb_build_object('allowed', false, 'reason', 'competency_missing',
      'message', 'Pass the required competency assessment to unlock this feature.',
      'required_competency', (select jsonb_build_object('key', key, 'name', name) from lab_registry.competencies where key = v_feature.required_competency));
  end if;

  if p_workspace is not null and not exists (
    select 1 from lab.workspace_members where workspace_id = p_workspace and user_id = p_uid and role in ('owner','member')) then
    return jsonb_build_object('allowed', false, 'reason', 'workspace_forbidden', 'message', 'You are not a member of this workspace.');
  end if;

  return jsonb_build_object('allowed', true, 'unlocked_by', v_cand.lesson_id);
end $$;

-- Returns null when allowed. When denied, writes the denial to the audit log and returns the
-- error envelope {ok:false, error:{...}}. Callers RETURN the envelope instead of raising, so the
-- audit row is not rolled back with the transaction.
create or replace function lab_private.gate(p_uid uuid, p_feature text, p_workspace uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d jsonb := lab_private.authorize(p_uid, p_feature, p_workspace);
begin
  if (d->>'allowed')::boolean then return null; end if;
  perform lab_private.audit(p_uid, 'authorize', p_feature, false, d);
  return jsonb_build_object('ok', false, 'error', d - 'allowed');
end $$;

create or replace function lab_private.fail(p_reason text, p_message text, p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'error', jsonb_build_object('reason', p_reason, 'message', p_message) || coalesce(p_extra, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------- workspaces
create or replace function lab_private.personal_workspace(p_uid uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid;
begin
  select id into v_ws from lab.workspaces where owner_id = p_uid and kind = 'personal';
  if v_ws is null then
    insert into lab.workspaces (owner_id, name, kind) values (p_uid, 'My practice workspace', 'personal')
    on conflict do nothing returning id into v_ws;
    if v_ws is null then select id into v_ws from lab.workspaces where owner_id = p_uid and kind = 'personal'; end if;
    insert into lab.workspace_members values (v_ws, p_uid, 'owner') on conflict do nothing;
    perform lab_private.emit(v_ws, 'workspace.created', p_uid, 'workspace.created:' || v_ws, jsonb_build_object('workspace_id', v_ws));
  end if;
  return v_ws;
end $$;

-- ---------------------------------------------------------------- curriculum lifecycle
create or replace function public.lab_admin_set_curriculum_state(p_version uuid, p_state text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v lab_registry.curriculum_versions; v_uid uuid := auth.uid(); v_review int;
begin
  if not lab_private.has_role(v_uid, 'admin') then
    perform lab_private.audit(v_uid, 'curriculum.state', p_version::text, false, jsonb_build_object('to', p_state));
    return lab_private.fail('not_admin', 'Only administrators can change curriculum state.');
  end if;
  select * into v from lab_registry.curriculum_versions where id = p_version for update;
  if v.id is null then return lab_private.fail('not_found', 'Unknown curriculum version.'); end if;
  if not ((v.state, p_state) in (('draft','under_review'),('under_review','draft'),('under_review','approved'),('approved','draft'),('approved','published'),('published','archived'),('archived','draft'))) then
    return lab_private.fail('invalid_transition', format('Cannot move a %s version to %s.', v.state, p_state));
  end if;
  if p_state = 'published' and not v.is_test_fixture then
    select count(*) into v_review from lab_registry.lessons where version_id = p_version and permission_review_required;
    if v_review > 0 then
      perform lab_private.audit(v_uid, 'curriculum.state', p_version::text, false, jsonb_build_object('to', p_state, 'pending_review', v_review));
      return lab_private.fail('review_pending', format('%s lessons still need permission review; this version cannot be published.', v_review), jsonb_build_object('pending_review', v_review));
    end if;
  end if;
  if p_state = 'published' then
    update lab_registry.curriculum_versions set state = 'archived', state_changed_at = now(), state_changed_by = v_uid where state = 'published';
  end if;
  update lab_registry.curriculum_versions set state = p_state, state_changed_at = now(), state_changed_by = v_uid where id = p_version;
  perform lab_private.audit(v_uid, 'curriculum.state', p_version::text, true, jsonb_build_object('from', v.state, 'to', p_state));
  return jsonb_build_object('ok', true, 'version', p_version, 'state', p_state);
end $$;

-- ---------------------------------------------------------------- learning progress
create or replace function public.lab_complete_lesson(p_lesson_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_version uuid := lab_private.published_version(); l lab_registry.lessons; v_missing text[];
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select * into l from lab_registry.lessons where version_id = v_version and lesson_id = p_lesson_id;
  if l.lesson_id is null then return lab_private.fail('not_found', 'Lesson is not in the published curriculum.'); end if;
  if not exists (select 1 from lab_private.entitlements(v_uid) e where e.programme_code = l.programme_code and l.level <= e.max_level) then
    perform lab_private.audit(v_uid, 'lesson.complete', p_lesson_id, false, jsonb_build_object('reason','not_entitled'));
    return lab_private.fail('not_entitled', 'Your plan does not include this lesson.');
  end if;
  select array_agg(p.requires_lesson_id) into v_missing
  from lab_registry.lesson_prerequisites p
  where p.version_id = v_version and p.lesson_id = p_lesson_id
    and not exists (select 1 from lab.lesson_progress g where g.user_id = v_uid and g.lesson_id = p.requires_lesson_id);
  if v_missing is not null then
    return lab_private.fail('prerequisites_missing', 'Complete the prerequisite lessons first.', jsonb_build_object('missing', to_jsonb(v_missing)));
  end if;
  insert into lab.lesson_progress (user_id, lesson_id) values (v_uid, p_lesson_id) on conflict do nothing;
  perform lab_private.emit(lab_private.personal_workspace(v_uid), 'lesson.completed', v_uid, 'lesson.completed:' || v_uid || ':' || p_lesson_id, jsonb_build_object('lesson_id', p_lesson_id));
  return jsonb_build_object('ok', true, 'lesson_id', p_lesson_id, 'completed', true);
end $$;

-- ---------------------------------------------------------------- practice sessions
create or replace function public.lab_start_practice(p_exercise text, p_mode text default 'guided')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); x lab_registry.exercises; v_ws uuid; v_id uuid; d jsonb;
begin
  select * into x from lab_registry.exercises where key = p_exercise;
  if x.key is null then return lab_private.fail('not_found', 'Unknown exercise.'); end if;
  if p_mode is null or p_mode not in ('guided','free','workplace','assessment') then return lab_private.fail('invalid_mode', 'Unknown practice mode.'); end if;
  d := lab_private.gate(v_uid, x.feature_key, null);
  if d is not null then return d; end if;
  v_ws := lab_private.personal_workspace(v_uid);
  insert into lab.practice_sessions (workspace_id, user_id, exercise_key, lesson_id, mode)
  values (v_ws, v_uid, x.key, x.lesson_id, p_mode) returning id into v_id;
  perform lab_private.emit(v_ws, 'practice.started', v_uid, 'practice.started:' || v_id, jsonb_build_object('session_id', v_id, 'exercise', x.key, 'mode', p_mode));
  return jsonb_build_object('ok', true, 'session_id', v_id, 'workspace_id', v_ws, 'exercise', x.key, 'title', x.title, 'instructions', x.instructions, 'mode', p_mode);
end $$;

create or replace function lab_private.open_session(p_uid uuid, p_session uuid) returns lab.practice_sessions
language plpgsql security definer set search_path = '' as $$
declare s lab.practice_sessions;
begin
  select * into s from lab.practice_sessions where id = p_session;
  if s.id is null or s.user_id is distinct from p_uid
     or not exists (select 1 from lab.workspace_members where workspace_id = s.workspace_id and user_id = p_uid and role in ('owner','member')) then
    perform lab_private.audit(p_uid, 'session.access', p_session::text, false, null);
    return null;
  end if;
  return s;
end $$;

-- ---------------------------------------------------------------- CRM practice app
create or replace function public.lab_crm_create_contact(p_session uuid, p_first text, p_last text, p_email text, p_stage text, p_source text default null, p_request_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); s lab.practice_sessions; c lab.crm_contacts; v_count int; d jsonb;
begin
  s := lab_private.open_session(v_uid, p_session);
  if s.id is null then return lab_private.fail('session_forbidden', 'This practice session is not yours.'); end if;
  if s.status <> 'open' then return lab_private.fail('session_closed', 'This practice session is closed. Start a new attempt.'); end if;
  d := lab_private.gate(v_uid, 'crm.contacts', s.workspace_id);
  if d is not null then return d; end if;
  select count(*) into v_count from lab.crm_contacts where workspace_id = s.workspace_id;
  if v_count >= lab_private.setting_int('max_contacts_per_workspace', 5000) then
    return lab_private.fail('storage_limit', 'This workspace has reached its contact storage limit. Reset a practice session to free space.');
  end if;
  if coalesce(lower(trim(p_email)), '') !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.example$' then
    return lab_private.fail('invalid_email', 'Use a fictional address on a reserved .example domain, for example name@company.example.', jsonb_build_object('field', 'email'));
  end if;
  if coalesce(trim(p_first), '') = '' or coalesce(trim(p_last), '') = '' then
    return lab_private.fail('missing_name', 'Enter a first and last name.', jsonb_build_object('field', 'name'));
  end if;
  if p_stage is null or p_stage not in ('lead','prospect','customer','former_customer') then
    return lab_private.fail('invalid_stage', 'Choose a lifecycle stage.', jsonb_build_object('field', 'lifecycle_stage'));
  end if;
  if exists (select 1 from lab.crm_contacts where workspace_id = s.workspace_id and email = lower(trim(p_email))) then
    return lab_private.fail('duplicate_email', 'A contact with this email already exists in your workspace.', jsonb_build_object('field', 'email'));
  end if;
  insert into lab.crm_contacts (workspace_id, session_id, first_name, last_name, email, lifecycle_stage, source, created_by)
  values (s.workspace_id, s.id, trim(p_first), trim(p_last), lower(trim(p_email)), p_stage, nullif(trim(p_source), ''), v_uid)
  returning * into c;
  perform lab_private.emit(s.workspace_id, 'contact.created', v_uid, coalesce('contact.created:' || p_request_id, 'contact.created:' || c.id),
    jsonb_build_object('contact_id', c.id, 'session_id', s.id, 'lifecycle_stage', c.lifecycle_stage));
  return jsonb_build_object('ok', true, 'contact', to_jsonb(c) - 'created_by');
end $$;

create or replace function public.lab_crm_update_contact(p_contact uuid, p_expected_version int, p_stage text default null, p_notes text default null, p_first text default null, p_last text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); c lab.crm_contacts; v_old text; d jsonb;
begin
  select * into c from lab.crm_contacts where id = p_contact for update;
  if c.id is null or not exists (select 1 from lab.workspace_members where workspace_id = c.workspace_id and user_id = v_uid and role in ('owner','member')) then
    perform lab_private.audit(v_uid, 'crm.update', p_contact::text, false, null);
    return lab_private.fail('not_found', 'Contact not found in your workspace.');
  end if;
  d := lab_private.gate(v_uid, 'crm.contacts', c.workspace_id);
  if d is not null then return d; end if;
  if c.version <> p_expected_version then
    return lab_private.fail('version_conflict', 'This contact changed since you opened it. Reload and try again.', jsonb_build_object('current_version', c.version));
  end if;
  if p_stage is not null and p_stage not in ('lead','prospect','customer','former_customer') then
    return lab_private.fail('invalid_stage', 'Choose a lifecycle stage.', jsonb_build_object('field', 'lifecycle_stage'));
  end if;
  if p_notes is not null and length(p_notes) > 2000 then
    return lab_private.fail('notes_too_long', 'Notes can be at most 2,000 characters.', jsonb_build_object('field', 'notes'));
  end if;
  v_old := c.lifecycle_stage;
  update lab.crm_contacts set
    lifecycle_stage = coalesce(p_stage, lifecycle_stage),
    notes = coalesce(p_notes, notes),
    first_name = coalesce(nullif(trim(p_first), ''), first_name),
    last_name = coalesce(nullif(trim(p_last), ''), last_name),
    version = version + 1, updated_at = now()
  where id = p_contact returning * into c;
  perform lab_private.emit(c.workspace_id, 'contact.updated', v_uid, 'contact.updated:' || c.id || ':' || c.version,
    jsonb_build_object('contact_id', c.id, 'version', c.version, 'from_stage', v_old, 'to_stage', c.lifecycle_stage, 'session_id', c.session_id));
  return jsonb_build_object('ok', true, 'contact', to_jsonb(c) - 'created_by');
end $$;

create or replace function public.lab_crm_list_contacts(p_session uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_ws uuid;
begin
  select id into v_ws from lab.workspaces where owner_id = v_uid and kind = 'personal';
  if v_ws is null then return jsonb_build_object('ok', true, 'contacts', '[]'::jsonb); end if;
  if (lab_private.authorize(v_uid, 'crm.read', v_ws)->>'allowed')::boolean is not true
     and (lab_private.authorize(v_uid, 'crm.contacts', v_ws)->>'allowed')::boolean is not true then
    return lab_private.fail('locked', 'CRM is locked for you.');
  end if;
  return jsonb_build_object('ok', true, 'contacts', coalesce((select jsonb_agg(to_jsonb(c) - 'created_by' order by c.created_at desc)
    from lab.crm_contacts c where c.workspace_id = v_ws and (p_session is null or c.session_id = p_session)), '[]'::jsonb));
end $$;

-- Deterministic validator for exercise crm.contact_types.v1 (no AI).
create or replace function lab_private.validate_crm_contact_types(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_created int; v_valid_email int; v_stage_change int; checks jsonb;
begin
  select count(*), count(*) filter (where email ~* '\.example$') into v_created, v_valid_email from lab.crm_contacts where session_id = p_session;
  select count(*) into v_stage_change from lab.domain_events
   where event_type = 'contact.updated' and payload->>'session_id' = p_session::text and payload->>'from_stage' is distinct from payload->>'to_stage';
  checks := jsonb_build_array(
    jsonb_build_object('id','created','label','At least one contact created in this attempt','passed', v_created >= 1, 'observed', v_created),
    jsonb_build_object('id','synthetic_email','label','Every contact uses a reserved .example address','passed', v_created >= 1 and v_valid_email = v_created, 'observed', v_valid_email),
    jsonb_build_object('id','lifecycle_update','label','A contact record was updated to a new lifecycle stage','passed', v_stage_change >= 1, 'observed', v_stage_change)
  );
  return jsonb_build_object('checks', checks, 'passed', not exists (select 1 from jsonb_array_elements(checks) e where not (e->>'passed')::boolean));
end $$;

create or replace function public.lab_submit_practice(p_session uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); s lab.practice_sessions; x lab_registry.exercises; r jsonb; v_new boolean := false; d jsonb;
begin
  s := lab_private.open_session(v_uid, p_session);
  if s.id is null then return lab_private.fail('session_forbidden', 'This practice session is not yours.'); end if;
  if s.status <> 'open' then return lab_private.fail('session_closed', 'This attempt was already submitted.'); end if;
  select * into x from lab_registry.exercises where key = s.exercise_key;
  d := lab_private.gate(v_uid, x.feature_key, s.workspace_id);
  if d is not null then return d; end if;
  if x.validator = 'crm_contact_types_v1' then r := lab_private.validate_crm_contact_types(p_session);
  else raise exception 'No validator for %', x.validator; end if;
  update lab.practice_sessions set status = 'submitted', submitted_at = now(), result = r, passed = (r->>'passed')::boolean where id = p_session;
  if (r->>'passed')::boolean and x.competency_key is not null and s.mode <> 'free' then
    insert into lab.student_competencies (user_id, competency_key, evidence_session) values (v_uid, x.competency_key, p_session)
    on conflict do nothing;
    v_new := found;
    if v_new then
      perform lab_private.emit(s.workspace_id, 'competency.achieved', v_uid, 'competency.achieved:' || v_uid || ':' || x.competency_key, jsonb_build_object('competency', x.competency_key, 'session_id', p_session));
    end if;
  end if;
  perform lab_private.emit(s.workspace_id, 'practice.submitted', v_uid, 'practice.submitted:' || p_session, jsonb_build_object('session_id', p_session, 'passed', r->'passed'));
  return r || jsonb_build_object('ok', true, 'session_id', p_session, 'competency', case when (r->>'passed')::boolean and x.competency_key is not null and s.mode <> 'free'
      then (select jsonb_build_object('key', key, 'name', name, 'provisional', provisional, 'newly_achieved', v_new) from lab_registry.competencies where key = x.competency_key) end,
    'mode', s.mode, 'note', case when s.mode = 'free' then 'Free Practice attempts give feedback but never change grades or competencies.' end);
end $$;

-- Reset: clears this attempt's records so the student can try again without penalty.
create or replace function public.lab_reset_practice(p_session uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); s lab.practice_sessions; v_n int;
begin
  s := lab_private.open_session(v_uid, p_session);
  if s.id is null then return lab_private.fail('session_forbidden', 'This practice session is not yours.'); end if;
  delete from lab.crm_contacts where session_id = p_session;
  get diagnostics v_n = row_count;
  update lab.practice_sessions set status = 'reset' where id = p_session and status = 'open';
  perform lab_private.emit(s.workspace_id, 'practice.reset', v_uid, 'practice.reset:' || p_session, jsonb_build_object('session_id', p_session, 'removed', v_n));
  return jsonb_build_object('ok', true, 'session_id', p_session, 'removed_contacts', v_n);
end $$;

-- ---------------------------------------------------------------- dashboard (real data only)
create or replace function public.lab_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_version uuid := lab_private.published_version(); v jsonb;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  select jsonb_build_object('ok', true,
    'curriculum', (select jsonb_build_object('id', id, 'label', label, 'state', state, 'is_test_fixture', is_test_fixture) from lab_registry.curriculum_versions where id = v_version),
    'entitlements', coalesce((select jsonb_agg(jsonb_build_object('programme', e.programme_code, 'name', p.name, 'max_level', e.max_level, 'level_name', lv.name, 'source', e.source) order by p.position)
        from lab_private.entitlements(v_uid) e join lab_registry.programmes p on p.code = e.programme_code join lab_registry.levels lv on lv.level = e.max_level), '[]'::jsonb),
    'subscription', (select jsonb_build_object('plan', s.plan_code, 'plan_name', pl.name, 'status', s.status, 'interval', s.billing_interval, 'period_end', s.current_period_end)
        from lab.subscriptions s join lab_registry.plans pl on pl.code = s.plan_code where s.user_id = v_uid order by s.created_at desc limit 1),
    'progress', coalesce((select jsonb_agg(jsonb_build_object('programme', x.programme_code, 'level', x.level, 'completed', x.done, 'total', x.total))
        from (select l.programme_code, l.level, count(*) total, count(g.lesson_id) done
              from lab_registry.lessons l join lab_private.entitlements(v_uid) e on e.programme_code = l.programme_code and l.level <= e.max_level
              left join lab.lesson_progress g on g.user_id = v_uid and g.lesson_id = l.lesson_id
              where l.version_id = v_version group by 1,2) x), '[]'::jsonb),
    'completed_lessons', (select coalesce(jsonb_agg(lesson_id order by completed_at), '[]'::jsonb) from lab.lesson_progress where user_id = v_uid),
    'competencies', (select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'provisional', c.provisional, 'achieved_at', sc.achieved_at)), '[]'::jsonb)
        from lab.student_competencies sc join lab_registry.competencies c on c.key = sc.competency_key where sc.user_id = v_uid),
    'practice', (select jsonb_build_object('total', count(*), 'submitted', count(*) filter (where status = 'submitted'), 'passed', count(*) filter (where passed)) from lab.practice_sessions where user_id = v_uid),
    'recent_activity', (select coalesce(jsonb_agg(jsonb_build_object('type', event_type, 'at', occurred_at, 'payload', payload) order by occurred_at desc), '[]'::jsonb)
        from (select * from lab.domain_events d where d.actor_id = v_uid order by occurred_at desc limit 10) d),
    'exercises', (select coalesce(jsonb_agg(jsonb_build_object('key', x.key, 'title', x.title, 'lesson_id', x.lesson_id, 'app', x.application_key, 'decision', lab_private.authorize(v_uid, x.feature_key, null))), '[]'::jsonb) from lab_registry.exercises x)
  ) into v;
  return v;
end $$;

create or replace function public.lab_feature_decisions(p_features text[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(f, lab_private.authorize(auth.uid(), f, null)), '{}'::jsonb) from unnest(p_features) f;
$$;

create or replace function public.lab_lesson(p_lesson_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_version uuid := lab_private.published_version(); l lab_registry.lessons;
begin
  select * into l from lab_registry.lessons where version_id = v_version and lesson_id = p_lesson_id;
  if l.lesson_id is null then return lab_private.fail('not_found', 'Lesson is not in the published curriculum.'); end if;
  return jsonb_build_object('ok', true, 'lesson_id', l.lesson_id, 'title', l.title, 'programme', l.programme_code, 'level', l.level, 'module', l.module_no, 'position', l.position,
    'application', l.application_key, 'completed', exists (select 1 from lab.lesson_progress where user_id = v_uid and lesson_id = l.lesson_id),
    'prerequisites', (select coalesce(jsonb_agg(jsonb_build_object('id', p.requires_lesson_id, 'title', r.title, 'completed', exists (select 1 from lab.lesson_progress g where g.user_id = v_uid and g.lesson_id = p.requires_lesson_id))), '[]'::jsonb)
        from lab_registry.lesson_prerequisites p join lab_registry.lessons r on r.version_id = p.version_id and r.lesson_id = p.requires_lesson_id where p.version_id = v_version and p.lesson_id = l.lesson_id),
    'exercises', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'title', title)), '[]'::jsonb) from lab_registry.exercises where lesson_id = l.lesson_id),
    'entitled', exists (select 1 from lab_private.entitlements(v_uid) e where e.programme_code = l.programme_code and l.level <= e.max_level));
end $$;

-- ---------------------------------------------------------------- preferences
create or replace function public.lab_get_preferences() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select prefs from lab.user_preferences where user_id = auth.uid()), '{}'::jsonb);
$$;

create or replace function public.lab_set_preferences(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if auth.uid() is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  -- keep only known keys with safe values
  v := jsonb_strip_nulls(jsonb_build_object(
    'theme', case when p_prefs->>'theme' in ('light','dark','system') then p_prefs->>'theme' end,
    'sidebarCollapsed', case when jsonb_typeof(p_prefs->'sidebarCollapsed') = 'boolean' then p_prefs->'sidebarCollapsed' end,
    'contextPanelOpen', case when jsonb_typeof(p_prefs->'contextPanelOpen') = 'boolean' then p_prefs->'contextPanelOpen' end,
    'contextPanelWidth', case when jsonb_typeof(p_prefs->'contextPanelWidth') = 'number' then to_jsonb(least(340, greatest(300, (p_prefs->>'contextPanelWidth')::numeric))) end,
    'lowBandwidth', case when jsonb_typeof(p_prefs->'lowBandwidth') = 'boolean' then p_prefs->'lowBandwidth' end,
    'mode', case when p_prefs->>'mode' in ('learning','working') then p_prefs->'mode' end));
  insert into lab.user_preferences (user_id, prefs) values (auth.uid(), v)
  on conflict (user_id) do update set prefs = lab.user_preferences.prefs || excluded.prefs, updated_at = now();
  return (select prefs from lab.user_preferences where user_id = auth.uid());
end $$;

-- ---------------------------------------------------------------- billing (provider-independent, mock adapter in dev)
-- Called only by trusted server code (webhook handler with the service role). Idempotent on (provider, event id).
create or replace function lab_private.apply_billing_event(p_provider text, p_event_id text, p_type text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ev bigint; v_uid uuid := (p_payload->>'user_id')::uuid; v_sub lab.subscriptions; v_plan lab_registry.plans; v_out text; v_int text;
begin
  insert into lab.billing_events (provider, provider_event_id, event_type, user_id, payload)
  values (p_provider, p_event_id, p_type, v_uid, p_payload)
  on conflict (provider, provider_event_id) do nothing returning id into v_ev;
  if v_ev is null then return jsonb_build_object('duplicate', true); end if;

  select * into v_sub from lab.subscriptions where provider = p_provider and provider_ref = p_payload->>'subscription_ref';

  if p_type = 'subscription.created' then
    select * into v_plan from lab_registry.plans where code = p_payload->>'plan' and not is_legacy and active;
    if v_plan.code is null then raise exception 'Unknown or inactive plan %', p_payload->>'plan'; end if;
    if jsonb_array_length(coalesce(p_payload->'programmes','[]')) <> least(v_plan.programme_allowance, 5) and v_plan.programme_allowance < 5 then
      raise exception 'Plan % needs exactly % programme(s)', v_plan.code, v_plan.programme_allowance;
    end if;
    v_int := coalesce(p_payload->>'interval', 'month');
    insert into lab.subscriptions (user_id, plan_code, status, billing_interval, current_period_start, current_period_end, provider, provider_ref)
    values (v_uid, v_plan.code, 'active', v_int, now(), now() + case when v_int = 'year' then interval '1 year' else interval '1 month' end, p_provider, p_payload->>'subscription_ref')
    returning * into v_sub;
    insert into lab.subscription_programmes select v_sub.id, x from jsonb_array_elements_text(coalesce(p_payload->'programmes','[]')) x;
    v_out := 'created';
  elsif v_sub.id is null then
    raise exception 'Unknown subscription %', p_payload->>'subscription_ref';
  elsif p_type = 'invoice.paid' then
    update lab.subscriptions set status = 'active', grace_until = null,
      current_period_start = current_period_end,
      current_period_end = current_period_end + case when billing_interval = 'year' then interval '1 year' else interval '1 month' end,
      updated_at = now() where id = v_sub.id;
    v_out := 'renewed';
  elsif p_type = 'invoice.payment_failed' then
    update lab.subscriptions set status = 'past_due', grace_until = now() + make_interval(days => lab_private.setting_int('past_due_grace_days', 7)), updated_at = now() where id = v_sub.id;
    v_out := 'past_due';
  elsif p_type = 'subscription.plan_changed' then
    select * into v_plan from lab_registry.plans where code = p_payload->>'plan' and not is_legacy and active;
    if v_plan.code is null then raise exception 'Unknown plan'; end if;
    update lab.subscriptions set plan_code = v_plan.code, updated_at = now() where id = v_sub.id;
    if p_payload ? 'programmes' then
      delete from lab.subscription_programmes where subscription_id = v_sub.id;
      insert into lab.subscription_programmes select v_sub.id, x from jsonb_array_elements_text(p_payload->'programmes') x;
    end if;
    v_out := 'plan_changed';
  elsif p_type = 'subscription.cancelled' then
    update lab.subscriptions set status = 'cancelled', cancel_at_period_end = true, updated_at = now() where id = v_sub.id;
    v_out := 'cancelled';
  elsif p_type = 'subscription.expired' then
    update lab.subscriptions set status = 'expired', updated_at = now() where id = v_sub.id;
    v_out := 'expired';
  else
    v_out := 'ignored';
  end if;
  update lab.billing_events set processed_at = now(), outcome = v_out, subscription_id = coalesce(v_sub.id, subscription_id) where id = v_ev;
  return jsonb_build_object('outcome', v_out, 'subscription_id', v_sub.id);
end $$;

-- ---------------------------------------------------------------- grants
revoke all on all functions in schema lab_private from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'lab\_%' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
