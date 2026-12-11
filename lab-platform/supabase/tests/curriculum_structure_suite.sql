-- JOVLIS curriculum structure: database test suite (DEV ONLY). Read-only checks; nothing is written.
-- Structural only: no curriculum text lives in this file (the repository is public).
create temp table cur_test_results (n serial, name text, pass boolean, detail jsonb);

do $suite$
declare results jsonb := '[]'; v int; v2 int;
begin
  -- identity
  select count(*) into v from lab_registry.lessons where lesson_uuid is null or display_code is null or sort_order is null;
  results := results || jsonb_build_object('name','every lesson has uuid, display code and sort order','pass', v = 0, 'detail', v);
  select count(*) into v from lab_registry.lessons l join lab_registry.lesson_identities i on i.lesson_uuid = l.lesson_uuid
   where i.legacy_lesson_id <> l.lesson_id;
  results := results || jsonb_build_object('name','legacy lesson ids unchanged (identity table agrees)','pass', v = 0, 'detail', v);
  select count(*) into v from lab_registry.lessons l
   where l.lesson_uuid <> extensions.uuid_generate_v5('6f1d1c3e-8b1a-4c55-9b77-0a6a3f0c2b10'::uuid, l.lesson_id);
  results := results || jsonb_build_object('name','lesson_uuid is the UUIDv5 of the legacy id','pass', v = 0, 'detail', v);
  select count(*) - count(distinct (version_id, display_code)) into v from lab_registry.lessons;
  results := results || jsonb_build_object('name','display codes unique per curriculum version','pass', v = 0, 'detail', v);

  -- Automation & AI structure
  select count(*) into v from lab_registry.lessons
   where programme_code = 'AI' and display_code <> format('AI-M%s-L%s', lpad(module_no::text, 2, '0'), position);
  results := results || jsonb_build_object('name','AI display code follows placement (module, position)','pass', v = 0, 'detail', v);
  select count(*) into v from lab_registry.lessons
   where programme_code = 'AI' and level <> case when module_no <= 5 then 1 when module_no <= 10 then 2 when module_no <= 15 then 3 when module_no <= 20 then 4 else 5 end;
  results := results || jsonb_build_object('name','AI level follows five modules per level','pass', v = 0, 'detail', v);
  select count(*) into v from lab_registry.lessons where programme_code = 'AI' and module_no between 16 and 25;
  select count(*) into v2 from lab_registry.lessons where programme_code = 'AI' and module_no between 19 and 25 and lesson_id !~ format('-m%s-', module_no);
  results := results || jsonb_build_object('name','AI modules 16-25 hold 50 lessons; the 35 renumbered ones keep legacy ids','pass', v = 50 and v2 = 35, 'detail', jsonb_build_object('m16_25', v, 'renumbered', v2));
  select count(*) into v from public.lab_module_gaps('AI') g where g.module_no >= 16;
  results := results || jsonb_build_object('name','AI modules 16-25 all have a module record','pass', v = 0, 'detail', v);
  select count(*) into v from lab_registry.modules where programme_code = 'AI' and former_module_no is not null;
  results := results || jsonb_build_object('name','former modules 19 and 20 recorded on 24 and 25','pass',
    v = 2 and exists (select 1 from lab_registry.modules where programme_code='AI' and module_no=24 and former_module_no=19)
          and exists (select 1 from lab_registry.modules where programme_code='AI' and module_no=25 and former_module_no=20), 'detail', v);
  select count(*) into v from lab_registry.modules where review_status in ('approved','published');
  results := results || jsonb_build_object('name','no module is approved or published by automation','pass', v = 0, 'detail', v);
  -- modules table not readable by students
  results := results || jsonb_build_object('name','students cannot read module table or gap RPC directly','pass',
    not has_table_privilege('authenticated','lab_registry.modules','select')
    and not has_function_privilege('authenticated','public.lab_module_gaps(text)','execute'));

  insert into cur_test_results (name, pass, detail)
  select e->>'name', (e->>'pass')::boolean, e->'detail' from jsonb_array_elements(results) e;
end $suite$;

select n, pass, name, case when pass then null else detail end as detail from cur_test_results order by n;
