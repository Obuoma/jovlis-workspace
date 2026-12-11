-- Reverses 20261211190000_module_structure.sql. Lesson rows are not touched.
drop function if exists public.lab_module_gaps(text);
drop table if exists lab_registry.modules;
