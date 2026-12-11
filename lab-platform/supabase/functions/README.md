# Edge functions (source only: NOT deployed, NOT tested against a live service)

| Function | Purpose | Status |
|---|---|---|
| `lecture-url` | Returns a short-lived signed URL for a published lecture PDF after `lab_lecture_open` allows it | Written, untested, not deployed |
| `ghl-worker` | Delivers `lab.integration_event_outbox` rows to the GoHighLevel API | Written, untested, inactive: needs an approved Private Integration Token |
| `ghl-webhook` | Receives confirmation webhooks from GoHighLevel workflows and records them | Written, untested, not deployed |

The database side of the same flow (outbox, mock adapter, webhook handling) is tested on the dev
project by `../tests/integration_suite.sql`. Only the mock adapter has been exercised; nothing here has
talked to GoHighLevel. Do not describe these as working until each has been deployed to dev and tested.

Required secrets (set with `supabase secrets set`, never committed): see `../../docs/DEVELOPMENT_SETUP.md`.

Four service-role-only wrappers these call (`lab_integration_adapter_mode`, `lab_integration_claim_outbox`,
`lab_integration_complete_outbox`, `lab_integration_apply_webhook`) are specified in
`../../docs/GHL_INTEGRATION.md` and are not yet in a migration. Today the mock dispatcher
(`lab_private.mock_ghl_dispatch`) does that work inside the database.
