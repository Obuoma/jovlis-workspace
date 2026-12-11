-- Rollback for 20261211150000_lab_foundation.sql (dev only).
-- Removes the Simulation Lab schemas. Never run on production: it drops lab student data.
-- Run 20261211150100_lab_functions.down.sql first.
drop schema if exists lab cascade;
drop schema if exists lab_registry cascade;
drop schema if exists lab_private cascade;
