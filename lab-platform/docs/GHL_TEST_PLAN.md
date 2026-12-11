# GHL live integration test plan (dev only)

Status: **PROPOSED, NOT ACTIVATED.** Nothing in this plan has been run against GoHighLevel. No workflow, tag, template or contact has been created. Activation waits for Joy's written confirmation of the test contact and the workflow below.

Location: JOVLIS sub-account (location id held in the `GHL_LOCATION_ID` edge-function secret on `jovlis-dev`; never in this repo).
Supabase side: `jovlis-dev` only. Production Supabase is not touched.

## 1. Scopes (Private Integration token)

Scopes come from the GHL operation catalogue (`requiredScopes` per operation, checked 2026-12-11). Least privilege for this test:

| Scope | Why | Operations used |
|---|---|---|
| `contacts.readonly` | Read the test contact back and confirm tags | `GET /contacts/{contactId}` |
| `contacts.write` | Find-or-create the test contact; add and remove the trigger tag | `POST /contacts/upsert`, `POST /contacts/{id}/tags`, `DELETE /contacts/{id}/tags` |

Not requested: workflows (the Workflow API returns 403 for this location anyway), courses, payments, conversations, calendars, opportunities, locations write, users. If the existing token carries more scopes than these, the worker still calls only the four endpoints above; the token should ideally be re-issued with only these two scopes.

Notes:
- `POST /contacts/upsert` with a `tags` field **replaces all of a contact's tags**, so the worker never sends `tags` on upsert; tags change only through the add/remove endpoints.
- `GET /contacts/lookup` is documented as OAuth-only, so it is not used with a Private Integration token.
- Rate limit: 100 requests / 10 s, 200k / day. The test uses fewer than 30 requests.

## 2. Test contact

- One staff-owned contact, named by Joy (an address Joy controls, e.g. a `+test` alias). Proposed display name: `JOVLIS DEV TEST`.
- Must not be a student, must not be in any existing course, offer, group or workflow.
- The contact's GHL id is stored only in the dev database (`lab.ghl_contacts`), never in the repo or docs.

## 3. Test credential templates (created by Joy or with Joy's go-ahead in the GHL dashboard)

| Template | Name | Notes |
|---|---|---|
| Badge | `JOVLIS DEV TEST BADGE` | Plain test artwork; no real programme name |
| Certificate | `JOVLIS DEV TEST CERTIFICATE` | Watermarked "TEST, NOT A JOVLIS CREDENTIAL" |

Supabase side: the existing dev template `dev-test-badge` (only active template) plus a new inactive-by-default `dev-test-certificate`.

## 4. Workflow: "JOVLIS — DEV — Credential Integration Test"

| Part | Setting |
|---|---|
| Trigger | Contact Tag Added, tag = `jovlis-dev-credential-test` |
| Filter | Contact id equals the test contact (second guard so no other contact can ever pass) |
| Action 1 | Issue Badge: `JOVLIS DEV TEST BADGE` |
| Action 2 | Issue Certificate: `JOVLIS DEV TEST CERTIFICATE` (step 2 of the test only) |
| Action 3 | Webhook POST to dev `ghl-webhook` function, header `x-jovlis-webhook-secret`, body: contact id, template name, event `issued`, workflow run time |
| Action 4 | Remove tag `jovlis-dev-credential-test` |
| Communications | **None.** No email, SMS, notification or course enrolment actions. Re-entry off. |

Second workflow (optional, confirmation): trigger **Badge Issued / Certificate Issued** filtered to the test contact, action Webhook to the same endpoint with event `issued_confirmed`. This uses GHL's own issued trigger, so the record is not marked issued merely because the tag was accepted.

## 5. Confirmation mechanism

1. Supabase decides eligibility and writes an outbox row (`pending`).
2. `ghl-worker` adds the tag. HTTP 200 moves the outbox row to `sent` and the credential to `requested`. **Not issued.**
3. Only the signed webhook from the Issued trigger moves the credential to `issued`.
4. Fallback: if no webhook arrives in 15 minutes, the credential shows `awaiting_confirmation` in Admin → Integrations, and an admin can confirm it manually after checking the GHL contact record.

## 6. Test sequence

1. Upsert test contact, store mapping.
2. Mark test lesson set complete for the synthetic dev student linked to the test contact; eligibility check passes.
3. Outbox row created (pending).
4. Worker adds tag; outbox `sent`; credential `requested`.
5. Workflow issues badge.
6. Issued webhook received and verified; credential `issued`.
7. Tag removed by workflow; worker reads contact back to confirm.
8. Student view shows the badge; admin view shows the audit trail.
9. Rollback run (section 7) and residue check.

Negative tests:
- **Duplicates:** run steps 3-4 twice; unique `(user_id, template_key)` and outbox idempotency key keep one credential; a second Issued webhook is ignored.
- **Failed issuance:** disable action 1, run; no webhook arrives, credential stays `awaiting_confirmation`, nothing is marked issued.
- **Retries:** worker run with a forced 429/5xx (mock) and one real transient failure if it happens; backoff, max attempts, then `dead`.
- **Unauthorised issuance:** webhook without/with a wrong secret → 401 and no state change; tag added to a non-test contact by hand is blocked by the workflow filter; a student calling the issue RPC gets `forbidden`.

## 7. Rollback

1. Remove `jovlis-dev-credential-test` from the test contact.
2. Set the workflow to Draft (or delete it if Joy prefers).
3. Revoke the test badge and certificate in GHL.
4. Set `ghl_adapter` back to `mock` in dev settings.
5. Mark dev test credentials `revoked`; outbox rows `cancelled`.
6. Optionally delete the test contact (Joy's choice).

No production data, student, workflow, product or community is involved at any step.

## 8. Still needed before activation

- Joy names the test contact and confirms the workflow above.
- Service-role wrapper RPCs (`lab_integration_*`) migration on dev.
- Deploy `ghl-worker` and `ghl-webhook` to dev; add `GHL_WEBHOOK_SECRET` and `WORKER_INVOKE_SECRET` secrets.
- Verify that `GHL_PRIVATE_INTEGRATION_TOKEN` and `GHL_LOCATION_ID` are present (the worker reports presence only, never the value).
- Joy (or Claude with Joy's go-ahead) builds the two templates and the workflow in the dashboard, since the Workflow API is not enabled.
