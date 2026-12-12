-- JOVLIS: Programme -> Level -> Module -> Lesson for the student's Learning Path and programme dashboards.
-- Every lesson carries the caller's own state (completed / available / locked + reason). Read-only.
-- Rollback: rollback/20261211230000_curriculum_view.down.sql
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
revoke all on function public.lab_curriculum(text) from public, anon;
grant execute on function public.lab_curriculum(text) to authenticated;
