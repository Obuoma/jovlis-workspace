# Edge functions

| Function | Purpose | Status |
|---|---|---|
| `lecture-url` | Returns a short-lived signed URL for a published lecture PDF after `lab_lecture_open` allows it | Written, untested, not deployed |
| `ghl-worker` | Delivers `lab.integration_event_outbox` rows to the GoHighLevel API | Deployed to jovlis-dev 2026-12-11. Auth and health tested; inactive while `ghl_adapter = mock`. Never called GHL. |
| `lab-grade` | Grades a simulation scenario from the student's saved records (formal Assessment results come only from here). Regenerates hidden scenario data from the stored seed, records `graded_by = 'server'`, locks assessment workspaces | Deployed to jovlis-dev 2026-12-12 (v1, verify_jwt off, own auth via `auth.getUser`). Unsigned and bad-token calls answer 401 (checked). DB side: `../tests/server_grading_suite.sql` 19/19. A signed-in end-to-end call still needs a real dev login. |
| `ghl-webhook` | Receives issuance confirmations (`?kind=badge|certificate`) from the GHL confirmation workflows | Deployed to jovlis-dev 2026-12-11. Rejection paths tested; no real GHL confirmation received yet. |

Secrets: `GHL_PRIVATE_INTEGRATION_TOKEN` and `GHL_LOCATION_ID` are Edge Function secrets set by Joy.
`GHL_WEBHOOK_SECRET` and `WORKER_INVOKE_SECRET` were generated inside the dev database (Supabase Vault)
and are read through the service-role-only RPC `lab_integration_secret`. Never print them.

Database RPCs these call (service role only): `lab_integration_adapter_mode`, `lab_integration_claim_outbox`,
`lab_integration_complete_outbox`, `lab_integration_apply_webhook`, `lab_integration_health`,
`lab_integration_secret` (migration `20261211200000_ghl_live_safeguards`). Tested by
`../tests/ghl_safeguards_suite.sql` (33/33 on dev). Test plan: `../../docs/GHL_TEST_PLAN.md`.

## lab-grade

`grader.js` is generated from `virtual-workplace/src/sim/grade.ts` (`npm run build:grader`) and committed.
The function imports that committed file from jsDelivr pinned to a commit, so the deployed grader is always
one that is in the repository history. After changing any grading code: rebuild, commit, push, update the
commit in `index.ts`, redeploy. `virtual-workplace/src/__tests__/grade.test.ts` fails if the committed bundle
and the source disagree. RPCs (service role only): `lab_grade_load`, `lab_grade_record`
(migration `20261212120000_server_grading`). Formal evidence for any future competency or certificate must
come from `lab.formal_results` / `lab_private.formal_evidence_ok()`, never from a browser-graded row.
