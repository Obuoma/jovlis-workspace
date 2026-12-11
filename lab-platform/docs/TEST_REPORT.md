# Test report

Status: **Tested (dev)**. Run on 11 Dec 2026 against `jovlis-dev` (free Supabase project). Production was not touched.

## Database suite: `lab-platform/supabase/tests/lab_suite.sql`

How it runs: the suite creates throwaway synthetic users inside one sub-transaction, exercises the public RPCs as those users (JWT claims set per step), records results, then rolls the whole sub-transaction back. A follow-up check confirmed nothing was left behind (0 test users, 0 contacts, 0 sessions, draft curriculum still `draft`).

Result: **51 of 51 passed.**

| Area | Tests |
|---|---|
| API surface | anon cannot execute lab RPCs; API roles have no schema access; private helpers (billing, authorize) not callable by students; RLS on every lab table |
| Authorisation reasons | not signed in, unknown feature, no subscription, not enrolled, feature not in published curriculum, lesson incomplete, level too low (upgrade plan suggested), competency missing, workspace forbidden |
| Plan rules | Mastery does not auto-unlock features; legacy one-time entitlement still grants access |
| Lessons | prerequisites enforced; lessons outside the published version rejected; opening practice never auto-completes lessons |
| 1F journey | open exercise, create synthetic contact, update record, submit, pass with provisional competency |
| CRM validation | real-looking email domains refused, duplicate email refused, stale edits refused (optimistic locking), double submission refused |
| Practice modes | failing attempt gets specific feedback; Free Practice never changes competencies; reset clears the attempt |
| Isolation | another student cannot edit, list, add to or submit my work; attempts are audited |
| Curriculum lifecycle | students cannot change state; draft cannot jump to published; unreviewed curriculum (625 lessons flagged) cannot be published |
| Billing (mock adapter) | idempotent events, failed payment grace, recovery, upgrade, cancel at period end, expiry removes access but keeps progress, append-only history |
| Preferences / dashboard | unknown keys dropped and values clamped; dashboard shows only the student's real progress |

## Supabase security advisor (dev)

- `rls_enabled_no_policy` (INFO, 35 tables): intentional. Lab tables are deny-by-default; access is only through the `lab_*` functions.
- `authenticated_security_definer_function_executable` (WARN, 13 functions): intentional. These are the student RPC surface; each one checks `auth.uid()` and the entitlement engine before acting, which the suite above covers.
- `auth_leaked_password_protection` (WARN): a project auth setting on dev. Not changed.

## Not yet tested

- Frontend unit and interaction tests (design foundation still being built).
- End-to-end browser test against dev: this container cannot reach `*.supabase.co` over HTTP.
