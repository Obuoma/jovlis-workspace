# Development setup

## Prerequisites
Node 20+, npm, and (for database work) the Supabase CLI or the Supabase dashboard SQL editor for the **dev** project only.

## Frontend
```
cd virtual-workplace
npm ci
npm test          # vitest
npm run build
npm run dev       # offline mock unless the variables below are set
```
`virtual-workplace/.env.local` (git-ignored):
```
VITE_SUPABASE_URL=https://<dev-project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<dev publishable key>   # never a service-role key
```

## Database (dev only)
1. Apply `lab-platform/supabase/migrations/*.sql` in filename order.
2. Run `seed/dev_seed.sql` then `seed/dev_seed_integration.sql` (test fixture, synthetic users, mock GHL settings). Never run seeds on production.
3. Run `tests/lab_suite.sql` (expect 51/51) and `tests/integration_suite.sql` (expect 47/47). Both roll themselves back.

## Edge functions (not deployed)
Secrets, set with `supabase secrets set` on **dev** only, never committed:

| Name | Used by |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | all (provided by Supabase) |
| `GHL_PRIVATE_INTEGRATION_TOKEN`, `GHL_LOCATION_ID`, `GHL_API_BASE_URL` | ghl-worker |
| `WORKER_INVOKE_SECRET` | ghl-worker (scheduler calls it) |
| `GHL_WEBHOOK_SECRET` | ghl-webhook (same value in the GHL workflow header) |

## Curriculum
The curriculum JSON is private and is not in this repository. `lab-platform/curriculum/validate.mjs` and `build_import_sql.py` take its path as an argument and write output outside the repo.
