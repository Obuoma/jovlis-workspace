-- JOVLIS: module structure (dev). Additive only.
-- Stores module titles and level per programme so the portal can show the revised structure
-- (e.g. Automation & AI modules 19-25) without renaming any lesson id.
-- Titles are seeded outside version control (curriculum content stays private).
-- Rollback: rollback/20261211190000_module_structure.down.sql

create table lab_registry.modules (
  programme_code text not null references lab_registry.programmes(code),
  module_no int not null check (module_no > 0),
  title text not null,
  level int not null check (level between 1 and 5),
  is_new boolean not null default false,
  former_module_no int,
  review_status text not null default 'draft'
    check (review_status in ('draft','under_review','approved','published','archived')),
  updated_at timestamptz not null default now(),
  primary key (programme_code, module_no)
);

alter table lab_registry.modules enable row level security;
-- No policies: read through SECURITY DEFINER RPCs only, like the rest of lab_registry.
revoke all on lab_registry.modules from anon, authenticated;

-- Every lesson's module_no must have a module row once a programme's modules are seeded.
create or replace function public.lab_module_gaps(p_programme text)
returns table (module_no int, lessons int)
language sql stable security definer set search_path = '' as $$
  select l.module_no, count(*)::int
  from lab_registry.lessons l
  where l.programme_code = p_programme
    and not exists (select 1 from lab_registry.modules m
                    where m.programme_code = l.programme_code and m.module_no = l.module_no)
  group by l.module_no order by 1;
$$;
revoke all on function public.lab_module_gaps(text) from public, anon, authenticated;
