# Deployment

**Production deployment: not done and not approved.**

## Dev (current)
1. Apply `supabase/migrations/*.sql` in order to `jovlis-dev`. They have already been applied.
2. Run `supabase/seed/dev_seed.sql`. It is **dev only**: it creates a published TEST FIXTURE and synthetic users.
3. Run `supabase/tests/lab_suite.sql`. It rolls itself back. Expected result: 51/51.
4. Frontend:
   ```
   cd virtual-workplace && npm ci && npm test && npm run build
   ```
   For local development, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`, which is git-ignored, to use the dev project. Without them the app runs on the offline mock.

## Rollback
To remove everything, run `rollback/20261211150100_lab_functions.down.sql` and then `rollback/20261211150000_lab_foundation.down.sql`. The second one drops the lab schemas, so it is for dev only.

## Production (proposed, needs approval)
1. Find the portal's source code and its hosting.
2. Apply the two migrations to production in a maintenance window. **Do not run the seed.** The migrations only add new schemas, so existing tables are untouched.
3. Import the **reviewed** curriculum as draft. Move it through review, approved and published, recording who approved each step.
4. Mount the lab inside the portal at `/lab` behind the existing login.
5. Connect the chosen payment provider's webhook after its own approval.
