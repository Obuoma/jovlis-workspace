# GHL live integration test plan (dev only), revision 2

Status: **APPROVED IN PRINCIPLE BY JOY (2026-12-11), NOT ACTIVATED.** Nothing has been created in GoHighLevel. Activation waits for Joy to confirm the staff test contact.

Revision 2 applies Joy's corrections: separate badge and certificate workflows, mandatory native confirmation, extra safeguards, notification and rollback checks.

Supabase side: `jovlis-dev` only. Production Supabase is not touched. Existing GHL workflows, products, communities and credentials are not touched.

## 1. Secrets

| Secret | Where | Who sets it | Status (checked 2026-12-11, by name only) |
|---|---|---|---|
| `GHL_PRIVATE_INTEGRATION_TOKEN` | jovlis-dev Edge Function secrets | Joy | present |
| `GHL_LOCATION_ID` | jovlis-dev Edge Function secrets | Joy | present |
| `GHL_WEBHOOK_SECRET` | jovlis-dev Supabase Vault | generated inside the database (64 hex chars) | present |
| `WORKER_INVOKE_SECRET` | jovlis-dev Supabase Vault | generated inside the database (64 hex chars) | present |

- The two generated secrets were created with `vault.create_secret(gen_random_bytes(32))` inside Postgres. Their values have never been printed, logged, committed or sent in chat.
- Edge functions read them through `lab_integration_secret()`, which only the service role can call and which returns nothing for any other name.
- Joy needs `GHL_WEBHOOK_SECRET` once, to paste into the GHL webhook header. Read it privately in the Supabase dashboard SQL editor (jovlis-dev): `select decrypted_secret from vault.decrypted_secrets where name = 'GHL_WEBHOOK_SECRET';`
- Presence was checked through the deployed `ghl-worker` health action, which returns true/false only.

## 2. Private Integration setup (GHL sub-account)

From HighLevel's "Private Integrations: Everything you need to know":
1. In the JOVLIS sub-account, open **Settings > Private Integrations** and click **Create New Integration**.
2. Name: `JOVLIS DEV Credential Test`. Description: `Dev-only: adds/removes test trigger tags on one staff test contact.`
3. Scopes: select **only** `View Contacts` (`contacts.readonly`) and `Edit Contacts` (`contacts.write`).
4. Create, then copy the token straight into the jovlis-dev Edge Function secret `GHL_PRIVATE_INTEGRATION_TOKEN`. HighLevel shows the token once.
5. After the test, rotate the token with **Rotate and expire this token now**, or delete the integration.

Editing scopes later does not issue a new token. HighLevel recommends rotating every 90 days.

## 3. Workflows (four, all in Draft until the contact is confirmed)

Confirmation must come from GHL's native **Badge Issued** and **Certificate Issued** triggers. A webhook inside the issuing workflow is not enough, so each credential type has an issuing workflow and a confirmation workflow.

| Workflow | Trigger and filter | Actions |
|---|---|---|
| **JOVLIS — DEV — Badge Integration Test** | Contact Tag Added = `jovlis-dev-badge-test`; filter: contact id = test contact | 1. Issue Badge: `JOVLIS DEV TEST BADGE`. 2. Remove tag `jovlis-dev-badge-test`. |
| **JOVLIS — DEV — Badge Integration Test — Confirmation** | Badge Issued, badge = `JOVLIS DEV TEST BADGE`; filter: contact id = test contact | Custom Webhook (below), `?kind=badge` |
| **JOVLIS — DEV — Certificate Integration Test** | Contact Tag Added = `jovlis-dev-certificate-test`; filter: contact id = test contact | 1. Issue Certificate: `JOVLIS DEV TEST CERTIFICATE`. 2. Remove tag `jovlis-dev-certificate-test`. |
| **JOVLIS — DEV — Certificate Integration Test — Confirmation** | Certificate Issued, certificate = `JOVLIS DEV TEST CERTIFICATE`; filter: contact id = test contact | Custom Webhook (below), `?kind=certificate` |

Settings for all four: allow re-entry **off**. No email, SMS, course, offer, group or community actions.

Custom Webhook action (confirmation workflows):
- Method `POST`, URL `https://rutyjzsmwjlpsficxfxx.supabase.co/functions/v1/ghl-webhook?kind=badge` (or `kind=certificate`).
- Header `x-jovlis-webhook-secret` = the Vault value. Header `content-type: application/json`.
- Raw JSON body: `{"contact_id": "{{contact.id}}", "template_name": "JOVLIS DEV TEST BADGE"}`. Use `JOVLIS DEV TEST CERTIFICATE` in the certificate workflow.

## 4. Test contact requirements

Joy names one contact that meets all of these:
- An email address JOVLIS staff control, ideally a new alias such as `name+jovlis-dev-test@…`, so no real student can match it.
- Created fresh for this test. Not a student, buyer or lead.
- No tags; not in any course, offer, membership, community group, pipeline or active workflow. This is checked in the dashboard before activation, because the Workflow API is not enabled for this location.
- Display name `JOVLIS DEV TEST`.
- Linked in dev with `lab_admin_link_test_contact`, which records who confirmed it and puts the contact id on the allowlist.

The worker never upserts contacts in test mode, so it cannot match or change an existing student record by email.

## 5. What HighLevel supports (verified against HighLevel documentation, 2026-12-11)

| Capability | Finding | Source |
|---|---|---|
| Issue Certificate action | Available in workflows; issued certificates appear in Memberships > Credentials > Issued Certificates | "Issue Certificates: Triggers and Actions" |
| Certificate Issued trigger | Available | same |
| Issue Badge action | Available; awards the badge to the contact that entered the workflow | "Automate Badge Issuance with Workflows" |
| Badge Issued trigger | Available; fires however the badge was issued | same |
| Duplicate badges | GHL awards each badge only once per contact; the workflow continues without a duplicate | same |
| Duplicate certificates | No once-per-contact rule documented. JOVLIS prevents a second trigger (section 6). | — |
| Certificate email | The recipient receives an email with a link to the certificate (manual issue). Not documented for workflow issue. | "How to manually issue certificates" |
| Badge email | The "Community Badge Issued" email can now be disabled in email settings (HighLevel staff reply, Nov 2026, ideas board; not yet in the help docs) | ideas.gohighlevel.com |
| Revoke certificate or badge | **Not documented.** No revoke action or API found. | — |
| Certificate expiry | Documented: when a certificate expires, its preview becomes unavailable | "HighLevel Credentials Preview: Memberships" |
| Webhook signing | Not supported. Custom Webhook sends static headers and merge fields only. | "Workflow Action - Custom webhook" |

Notifications: any certificate or badge email goes only to the staff test contact, because the workflows are filtered to that contact. Before activation, disable the "Community Badge Issued" email in the sub-account email settings if it is available, and check the certificate template's email setting.

## 6. JOVLIS-side safeguards (built and tested on dev)

| Safeguard | How |
|---|---|
| Webhook authentication | `x-jovlis-webhook-secret` compared in constant time with the Vault value; a wrong secret returns 401 and is recorded |
| Replay protection | Each issuance can be confirmed once; replays return `already_confirmed` |
| Correlation ids | Every issuance event has a `correlation_id`, carried on the outbox row, the confirmation and the audit entries |
| Timestamp validation | Confirmation must arrive within 120 min of JOVLIS triggering it. An optional `sent_at` is checked against 10 min of clock skew. |
| Contact id validation | The contact must be on the allowlist (test mode) and mapped to a JOVLIS user; ids must match `^[A-Za-z0-9]{10,40}$` |
| Template validation | The name must match an active template of the right kind for that endpoint; the trigger tag must match the template |
| Duplicate prevention | One credential per user and template. The trigger tag is added at most once per issuance; re-queued rows are refused. |
| Safe retries | 429/5xx: backoff (30 s doubling, max 1 h, 5 attempts). 4xx: no retry, credential marked failed. Timeout after sending: **no retry**, admin reconciliation. |
| Admin reconciliation | Unconfirmed or unknown-outcome issuances go to `reconciliation_pending`. An admin verifies in GHL and records a note. |
| Audit logs | Every refusal, send outcome, rejected webhook and confirmation is written to `lab.audit_logs` |
| Leased claims | Rows are leased for 2 min, so parallel workers never send the same row |
| Data minimisation | Webhook rows store contact id, template name and timestamps only |

## 7. Test sequence

1. Synthetic dev student passes the approved simulated assessment.
2. Supabase evaluates eligibility; the credential becomes `pending_issuance`.
3. Issuance event and outbox row are created, with a correlation id.
4. Worker resolves the mapped, allowlisted GHL contact.
5. Worker adds the trigger tag (`contacts.write`); the credential stays `pending_issuance`.
6. The GHL workflow issues the test badge or certificate.
7. The native Issued trigger sends the confirmation webhook.
8. Supabase validates it and sets `issued` / `confirmed_by_webhook`.
9. The credential shows on the student dashboard.

Negative tests: duplicate (re-queue after issue), failed issuance (deactivate the Issue action; nothing confirms; reconciliation), retries (forced 429 in the mock), unauthorised issuance (wrong secret, another contact, wrong template, a manual badge award to a non-allowlisted contact).

## 8. Rollback

1. Set all four workflows to Draft. Delete them only if Joy chooses.
2. Remove any remaining test tags from the test contact.
3. Certificates: set the test certificate's expiry to now, which makes its preview unavailable.
4. Badges: no revoke is documented. Check in the dashboard during the test whether one exists; otherwise the badge stays on the staff test contact only.
5. Templates `JOVLIS DEV TEST BADGE` / `JOVLIS DEV TEST CERTIFICATE`: deactivate.
6. Private Integration: rotate and expire the token, or delete the integration.
7. Dev: set `ghl_adapter` back to `mock`, empty the allowlist, and deactivate the two test templates.
8. Optionally delete the test contact (Joy's choice). No production resource is deleted at any step.

## 9. Test evidence so far (dev, mock and endpoint level; no GHL call made)

- `tests/ghl_safeguards_suite.sql`: 33/33 pass (rolled back after running).
- Deployed endpoints on jovlis-dev, called from inside the database:
  - worker health with the right secret: 200;
  - worker with the wrong secret: 403;
  - worker in mock mode: skipped;
  - webhook with the wrong secret: 401;
  - webhook for a non-allowlisted contact: rejected;
  - webhook with an unknown kind: 400.
