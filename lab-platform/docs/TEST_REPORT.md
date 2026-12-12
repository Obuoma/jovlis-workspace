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

## Integration suite: `lab-platform/supabase/tests/integration_suite.sql`

Same method (synthetic users, sub-transaction rolled back). Afterwards: 0 test users, 0 outbox rows, 0 credentials, 0 lecture documents, 0 reviews, settings restored. The Phase 1 suite was re-run after this migration: still 51/51.

Result: **47 of 47 passed** (mock GoHighLevel adapter; no live GHL calls).

| Area | Tests |
|---|---|
| Surface | integration internals not callable by students; credential and lecture RPCs not callable by anon; RLS on every table; lecture buckets private |
| Lesson identity | every lesson has a UUID and display code; AI legacy id kept while display code follows placement |
| Review workflow | students cannot review; automated review can never approve; admin without reviewer role cannot approve; approval needs ready-for-approval first; reviewer approval recorded with history |
| Identity sync | idempotent upsert; payload has no password, score or lesson data |
| Credentials (demo A) | subscription alone never eligible; competency → queued, not issued; no duplicate issuance; certificate stays in progress until all requirements met; contact synced before issuance; issued only after confirmation webhook; shown on dashboard |
| Webhook safety | duplicates ignored; unsigned cannot issue; signed but unearned cannot issue |
| Failure recovery | retries with backoff then dead-letter, credential marked failed; admin dashboard shows it; admin verification after manual check; students refused the dashboard; unconfirmed issuance goes to reconciliation; revocation recorded and queued |
| Curriculum access (demo C) | feature locked until lesson complete; unlocks after; later features stay locked; unlimited repeat attempts |
| Community (demo E) | general and own hub granted; no other hubs or alumni; on expiry hub revoked, alumni and general kept for a graduate |
| Lectures (demo D) | students cannot register; unpublished cannot open; approval before publishing; entitled student gets private path, watermark, TTL ≤ 300 s; reading state and notes restored; unentitled refused for reading and notes; access logged; lecture links to its exercise |

## Supabase security advisor (dev)

- `rls_enabled_no_policy` (INFO, 35 tables): intentional. Lab tables are deny-by-default; access is only through the `lab_*` functions.
- `authenticated_security_definer_function_executable` (WARN, 13 functions): intentional. These are the student RPC surface; each one checks `auth.uid()` and the entitlement engine before acting, which the suite above covers.
- `auth_leaked_password_protection` (WARN): a project auth setting on dev. Not changed.

## Frontend: `virtual-workplace` (vitest + Testing Library, jsdom)

Result: **17 of 17 passed.** Typecheck and `vite build` pass (JS 291 kB, 93 kB gzipped).

| File | What it covers |
|---|---|
| `preferences.test.ts` | System theme follows the device; panel width clamped to 300–340; bad stored values dropped |
| `mockJourney.test.ts` | Full 1F journey on the offline API. Lessons in order, no skipping; `.example` email rule; duplicate and stale-edit refusals; submit gives a provisional competency; double submit refused. Lessons are never auto-completed. Free Practice never grants competencies. Inactive, unenrolled and signed-out students are denied. Mastery does not auto-unlock. Reset removes only that attempt |
| `integration.test.ts` | Paid plan alone earns nothing; badge queued then issued only after confirmation; community grants own hub only and revokes on expiry; admin overview refused to students |
| `crmPractice.test.tsx` | Lock reason and "Open lesson" shown before the lesson is done; create → edit stage → submit → "All checks passed" in the UI; validation message for a real-looking email; dashboard shows zeros and the test-fixture notice for a new student, with no invented figures |

The production build was also smoke-tested in headless Chromium, in light and dark themes, across the dashboard, lab, catalogue, design gallery and practice pages. It produced no console errors.

The offline mock follows the same rules as the database. The database suite above is the authority on behaviour.

## Not yet tested

- **Live GoHighLevel**: no token, no workflows, functions not deployed (GHL_TEST_REPORT.md).
- **Edge functions** `lecture-url`, `ghl-worker`, `ghl-webhook`: written, not run.

- **End-to-end browser test against dev.** This container cannot reach `*.supabase.co` over HTTP, so `SupabaseLabApi` has not been exercised end to end.
- **Accessibility.** No automated axe audit or screen-reader pass yet.
