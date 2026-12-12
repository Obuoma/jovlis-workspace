-- JOVLIS Simulation Lab, Phase 0: server-authorised Administrator Preview (master prompt section 2).
-- Only users with role 'admin' can turn it on. It lasts 12 hours, is audited, and never changes a real
-- subscription, enrolment, lesson record or another student's data. Two modes:
--   admin   : every implemented feature in every programme and level is allowed (unlocked_by = 'admin_preview')
--   student : the administrator's entitlements are replaced by a previewed package, to see what a student sees
-- Rollback: rollback/20261211240000_admin_preview.down.sql

create table if not exists lab.admin_preview (
  user_id uuid primary key references auth.users(id),
  mode text not null check (mode in ('admin','student')),
  plan_code text references lab_registry.plans(code),
  programmes text[] not null default '{}',
  expires_at timestamptz not null default now() + interval '12 hours',
  updated_at timestamptz not null default now(),
  check (mode = 'admin' or plan_code is not null)
);
alter table lab.admin_preview enable row level security;
revoke all on table lab.admin_preview from public, anon, authenticated;

-- The caller's live preview, only while they are still an administrator and it has not expired.
create or replace function lab_private.preview(p_uid uuid) returns setof lab.admin_preview
language sql stable security definer set search_path = '' as $$
  select ap.* from lab.admin_preview ap
  where ap.user_id = p_uid and ap.expires_at > now() and lab_private.has_role(p_uid, 'admin');
$$;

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
  ),
  pv as (select * from lab_private.preview(p_uid)),
  effective as (
    -- no preview: the student's real entitlements
    select * from rows where not exists (select 1 from pv)
    union all
    -- Administrator Preview: every programme at every level
    select pr.code, 5, 'admin_preview' from lab_registry.programmes pr join pv on pv.mode = 'admin'
    union all
    -- Student Experience: the previewed package only (never the real subscription)
    select pr.code, p.max_level, 'preview:' || p.code
    from pv join lab_registry.plans p on p.code = pv.plan_code
    join lab_registry.programmes pr on p.programme_allowance >= 5 or pr.code = any (pv.programmes[1:p.programme_allowance])
    where pv.mode = 'student'
  )
  select programme_code, max(max_level), string_agg(distinct source, ',')
  from effective group by programme_code;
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

  -- Administrator Preview (admins only, time-limited, audited): skips lessons, levels and competencies,
  -- never workspace membership. It records nothing on the administrator's learning record.
  if exists (select 1 from lab_private.preview(p_uid) where mode = 'admin') then
    if p_workspace is not null and not exists (
      select 1 from lab.workspace_members where workspace_id = p_workspace and user_id = p_uid and role in ('owner','member')) then
      return jsonb_build_object('allowed', false, 'reason', 'workspace_forbidden', 'message', 'You are not a member of this workspace.');
    end if;
    return jsonb_build_object('allowed', true, 'unlocked_by', 'admin_preview');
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
  v_admin boolean := exists (select 1 from lab_private.preview(auth.uid()) where mode = 'admin');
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
    select ls.*, case when done then null when v_admin then null when not v_active then 'subscription_inactive' when v_max is null then 'not_enrolled'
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

create or replace function public.lab_admin_set_preview(p_mode text, p_plan text default null, p_programmes text[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_allow int;
begin
  if v_uid is null then return lab_private.fail('not_signed_in', 'Sign in first.'); end if;
  if not lab_private.has_role(v_uid, 'admin') then
    perform lab_private.audit(v_uid, 'admin_preview', coalesce(p_mode, ''), false, jsonb_build_object('reason', 'forbidden'));
    return lab_private.fail('forbidden', 'Administrator preview is only available to JOVLIS administrators.');
  end if;
  if p_mode = 'off' then
    update lab.admin_preview set expires_at = now(), updated_at = now() where user_id = v_uid;
  elsif p_mode = 'admin' then
    insert into lab.admin_preview (user_id, mode, plan_code, programmes, expires_at, updated_at)
    values (v_uid, 'admin', null, '{}', now() + interval '12 hours', now())
    on conflict (user_id) do update set mode = 'admin', plan_code = null, programmes = '{}', expires_at = excluded.expires_at, updated_at = now();
  elsif p_mode = 'student' then
    select programme_allowance into v_allow from lab_registry.plans where code = p_plan and active and not is_legacy;
    if v_allow is null then return lab_private.fail('invalid_plan', 'Choose one of the current packages.'); end if;
    if exists (select 1 from unnest(coalesce(p_programmes, '{}')) c where c not in (select code from lab_registry.programmes)) then
      return lab_private.fail('invalid_programme', 'Unknown programme.');
    end if;
    if v_allow < 5 and coalesce(cardinality(p_programmes), 0) = 0 then
      return lab_private.fail('programmes_required', 'Choose the programmes this package includes.');
    end if;
    insert into lab.admin_preview (user_id, mode, plan_code, programmes, expires_at, updated_at)
    values (v_uid, 'student', p_plan, coalesce(p_programmes[1:v_allow], '{}'), now() + interval '12 hours', now())
    on conflict (user_id) do update set mode = 'student', plan_code = excluded.plan_code, programmes = excluded.programmes, expires_at = excluded.expires_at, updated_at = now();
  else
    return lab_private.fail('invalid_mode', 'Mode must be admin, student or off.');
  end if;
  perform lab_private.audit(v_uid, 'admin_preview', p_mode, true, jsonb_build_object('plan', p_plan, 'programmes', p_programmes));
  return public.lab_admin_preview_status();
end $$;

create or replace function public.lab_admin_preview_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'is_admin', lab_private.has_role(auth.uid(), 'admin'),
    'preview', (select jsonb_build_object('mode', mode, 'plan', plan_code, 'programmes', programmes, 'expires_at', expires_at)
                from lab_private.preview(auth.uid())));
$$;

revoke all on function lab_private.preview(uuid) from public, anon, authenticated;
revoke all on function public.lab_admin_set_preview(text, text, text[]) from public, anon;
revoke all on function public.lab_admin_preview_status() from public, anon;
grant execute on function public.lab_admin_set_preview(text, text, text[]) to authenticated;
grant execute on function public.lab_admin_preview_status() to authenticated;
