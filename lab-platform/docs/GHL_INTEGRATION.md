# GoHighLevel integration

Status: **database side implemented and tested on dev with a mock adapter; live GHL integration not built,
not tested, and not enabled.** Production and the live GHL account were not changed.

## Division of responsibility

| System | Owns |
|---|---|
| Supabase (JOVLIS) | Student identity, entitlements, curriculum, progress, assessments, credential **eligibility**, the record of what was issued |
| GoHighLevel | CRM contact, marketing and student communications, Communities, the native certificate/badge issuing and display |
| Integration layer | Outbox → worker → GHL; GHL workflow → webhook → Supabase |

GHL never decides eligibility, and Supabase never sends student communications directly.

## Flow

```
Student action (lesson, assessment) ─▶ lab_private.evaluate_credentials
     eligible? ──▶ student_credentials.status = pending_issuance
                   credential_issuance_events (one per credential, idempotent)
                   integration_event_outbox  (topic ghl.credential.issue, idempotency_key)
                        │
                 adapter = mock ─▶ lab_private.mock_ghl_dispatch (dev; tested)
                 adapter = live ─▶ ghl-worker edge function (written; untested; inactive)
                        │   1. upsert contact (if not yet mapped)
                        │   2. add trigger tag  → GHL workflow → native "Issue Badge/Certificate"
                        ▼
                 GHL workflow "Certificate/Badge Issued" trigger → Webhook action
                        ▼
                 ghl-webhook edge function → lab_private.apply_ghl_webhook
                        ▼
                 status = issued, verification_status = confirmed_by_webhook
```

A 2xx from GHL means the request was accepted, **not** that the credential was issued. If no confirmation
arrives within 24 hours, `reconcile_credentials` moves the credential to the verification queue and an
administrator checks GHL and records the result (`lab_admin_verify_credential`).

## Outbox

`lab.integration_event_outbox`: topic (`ghl.contact.upsert`, `ghl.credential.issue`, `ghl.credential.revoke`,
`ghl.community.grant`, `ghl.community.revoke`), unique idempotency key, attempts, exponential backoff,
`dead` after `outbox_max_attempts` (5). A dead issuance marks the credential `failed`; it is shown on the
admin dashboard and can be verified or retried.

## Webhook inbox

`lab.integration_webhook_events`: unique `(source, external_event_id)` so duplicates are ignored; unsigned
events are stored but can never change a credential; a signed event can only complete a credential that is
already `pending_issuance` (it cannot create one).

## Webhook entry point and worker wrappers (not yet built)

The edge functions call four small `public` wrappers that will be granted to `service_role` only:
`lab_integration_adapter_mode()`, `lab_integration_claim_outbox(p_limit)` (select … for update skip locked),
`lab_integration_complete_outbox(p_id, p_ok, p_status, p_response)`, and `lab_integration_apply_webhook(...)`.
They are specified here and will be added in the migration that enables the live adapter.

## Settings (`lab_private.settings`)

| Key | Dev value | Meaning |
|---|---|---|
| `ghl_adapter` | `mock` | `live` only after approval and a token |
| `ghl_mock_auto_confirm` | 1 | mock also emits the confirmation webhook |
| `outbox_max_attempts` | 5 | then dead-letter |
| `ghl_community_portal_url` | client portal URL | shown on the Community page |

## What must happen before going live (each needs approval)

1. Private Integration Token with minimal scopes, stored only as an edge function secret.
2. Inspect existing workflows (the API cannot list them here).
3. Build the GHL workflows (one per credential template or one routed by tag), each ending in a Webhook action
   with the shared secret header.
4. Deploy the three edge functions to dev, test with a **test contact only**, write the results into
   GHL_TEST_REPORT.md.
