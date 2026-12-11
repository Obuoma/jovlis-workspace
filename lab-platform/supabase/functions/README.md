# Edge functions

| Function | Purpose | Status |
|---|---|---|
| `lecture-url` | Returns a short-lived signed URL for a published lecture PDF after `lab_lecture_open` allows it | Written, untested, not deployed |
| `ghl-worker` | Delivers `lab.integration_event_outbox` rows to the GoHighLevel API | Deployed to jovlis-dev 2026-12-11. Auth and health tested; inactive while `ghl_adapter = mock`. Never called GHL. |
| `ghl-webhook` | Receives issuance confirmations (`?kind=badge|certificate`) from the GHL confirmation workflows | Deployed to jovlis-dev 2026-12-11. Rejection paths tested; no real GHL confirmation received yet. |

Secrets: `GHL_PRIVATE_INTEGRATION_TOKEN` and `GHL_LOCATION_ID` are Edge Function secrets set by Joy.
`GHL_WEBHOOK_SECRET` and `WORKER_INVOKE_SECRET` were generated inside the dev database (Supabase Vault)
and are read through the service-role-only RPC `lab_integration_secret`. Never print them.

Database RPCs these call (service role only): `lab_integration_adapter_mode`, `lab_integration_claim_outbox`,
`lab_integration_complete_outbox`, `lab_integration_apply_webhook`, `lab_integration_health`,
`lab_integration_secret` (migration `20261211200000_ghl_live_safeguards`). Tested by
`../tests/ghl_safeguards_suite.sql` (33/33 on dev). Test plan: `../../docs/GHL_TEST_PLAN.md`.
