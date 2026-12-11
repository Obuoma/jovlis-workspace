-- Rollback for 20261211240000_admin_preview.sql: restores the previous entitlements, authorize and
-- lab_curriculum, then removes the preview functions and table. Running it ends every active preview.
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

create or replace function public.lab_curriculum(p_programme text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_version uuid := lab_private.published_version(); v_max int; v_active boolean; v_levels jsonb;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if not exists (select 1 from lab_registry.lessons where version_id = v_version and programme_code = p_programme) then
    return lab_private.fail('not_found', 'Programme not found in the published curriculum.');
  end if;
  select max(max_level) into v_max from lab_private.entitlements(v_uid) where programme_code = p_programme;
  v_active := exists (select 1 from lab_private.entitlements(v_uid));
  with ls as (
    select l.*, exists (select 1 from lab.lesson_progress g where g.user_id = v_uid and g.lesson_id = l.lesson_id) done,
      (select coalesce(jsonb_agg(jsonb_build_object('id', p.requires_lesson_id, 'title', r.title)), '[]'::jsonb)
         from lab_registry.lesson_prerequisites p join lab_registry.lessons r on r.version_id = p.version_id and r.lesson_id = p.requires_lesson_id
        where p.version_id = v_version and p.lesson_id = l.lesson_id) pre,
      exists (select 1 from lab_registry.lesson_prerequisites p where p.version_id = v_version and p.lesson_id = l.lesson_id
              and not exists (select 1 from lab.lesson_progress g where g.user_id = v_uid and g.lesson_id = p.requires_lesson_id)) pre_missing
    from lab_registry.lessons l where l.version_id = v_version and l.programme_code = p_programme
  ), st as (
    select ls.*, case when done then null when not v_active then 'subscription_inactive' when v_max is null then 'not_enrolled'
                      when level > v_max then 'level_too_low' when pre_missing then 'prerequisites_missing' end reason from ls
  ), mods as (
    select level, module_no, jsonb_build_object('module', module_no,
      'title', (select m.title from lab_registry.modules m where m.programme_code = p_programme and m.module_no = st.module_no),
      'lessons', jsonb_agg(jsonb_build_object('lesson_id', lesson_id, 'title', title, 'level', level, 'module', module_no, 'position', position,
        'minutes', recommended_minutes, 'application', application_key,
        'state', case when done then 'completed' when reason is not null then 'locked' else 'available' end, 'lock_reason', reason,
        'prerequisites', pre, 'has_practice', exists (select 1 from lab_registry.exercises x where x.lesson_id = st.lesson_id),
        'lecture_published', exists (select 1 from lab_registry.lecture_documents d where d.legacy_lesson_id = st.lesson_id and d.kind = 'pdf' and d.review_status = 'published'))
        order by position)) m
    from st group by level, module_no
  )
  select jsonb_agg(jsonb_build_object('level', lv, 'name', (array['Beginner','Intermediate','Professional','Specialist','Master Practitioner'])[lv],
           'hours', null, 'project', null, 'unlocked', v_active and v_max is not null and lv <= v_max,
           'modules', (select jsonb_agg(m order by module_no) from mods where mods.level = lv)) order by lv)
    into v_levels from (select distinct level lv from mods) x;
  return jsonb_build_object('ok', true, 'programme', p_programme, 'enrolled', v_active and v_max is not null, 'max_level', coalesce(v_max, 0),
    'levels', coalesce(v_levels, '[]'::jsonb), 'placeholder_titles', false);
end $$;

drop function if exists public.lab_admin_set_preview(text, text, text[]);
drop function if exists public.lab_admin_preview_status();
drop function if exists lab_private.preview(uuid);
drop table if exists lab.admin_preview;
