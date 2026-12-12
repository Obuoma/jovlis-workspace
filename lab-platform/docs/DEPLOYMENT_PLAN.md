# Deployment plan

**Production deployment: not done and not approved.**

## Dev (current)
1. Apply `supabase/migrations/*.sql` in order to `jovlis-dev`. They have already been applied.
2. Run `supabase/seed/dev_seed.sql` and `dev_seed_integration.sql`. They are **dev only**: a published TEST FIXTURE, synthetic users, a test badge and mock GHL settings.
3. Run `supabase/tests/lab_suite.sql` (51/51) and `integration_suite.sql` (47/47). Both roll themselves back.
4. Frontend:
   ```
   cd virtual-workplace && npm ci && npm test && npm run build
   ```
   For local development, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`, which is git-ignored, to use the dev project. Without them the app runs on the offline mock.

## Rollback
See ROLLBACK_PLAN.md.

## Production (proposed, needs approval)
1. Find the portal's source code and its hosting.
2. Apply the three migrations to production in a maintenance window. **Do not run the seed.** The migrations only add new schemas, so existing tables are untouched.
3. Import the **reviewed** curriculum as draft. Move it through review, approved and published, recording who approved each step.
4. Mount the lab inside the portal at `/lab` behind the existing login.
5. Connect the chosen payment provider's webhook after its own approval.
6. GoHighLevel, each step separately approved: Private Integration Token; inspect existing workflows; build issue/grant workflows with the webhook action; deploy `ghl-worker`, `ghl-webhook`, `lecture-url`; test with one staff test contact; only then set `ghl_adapter = 'live'` and activate approved templates.
7. Community domain (community.jovlis.org): add the CNAME HighLevel provides, without touching existing records. Needs approval.
