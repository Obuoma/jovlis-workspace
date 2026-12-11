# Certificate workflows

Status: **data model and eligibility tested on dev; GHL workflows not built.** All 25 certificate templates are
inactive.

## Eligibility (seeded; editable per template)

A Level N certificate for a programme requires **both**:

1. Every lesson of that programme and level in the published curriculum completed (`lessons_completed`).
2. A passed post-level assessment for that programme and level, at least 70% (`assessment_passed`).

Tested: a student with part of a level done stays `in_progress`; an unsigned or unearned webhook cannot issue it.
The 70% threshold and any instructor-approval requirement are JOVLIS academic decisions, not yet confirmed.

## Issuance (proposed GHL setup, per template)

1. Certificate template designed in GHL (official logo, unaltered). Its name goes in `ghl_template_ref`.
2. Workflow: trigger **Contact Tag Added** = `jovlis-issue-cert-<prog>-l<level>` → action **Issue Certificate**
   (that template) → action **Webhook** to the `ghl-webhook` function with the shared-secret header and body
   `{ event_id, type: "credential.issued", contact_id, template_key, external_ref }`.
3. Optional: the native "Certificate Issued" trigger can send the webhook instead, so it fires only after GHL
   actually issued.
4. The tag is removed by the workflow after issue so a re-add does not re-issue.

## Revocation

Admin revokes in JOVLIS (reason required) → outbox `ghl.credential.revoke` → tag removal / revocation workflow.
Whether GHL supports revoking an issued certificate natively is **not verified**; if not, revocation is recorded
in JOVLIS and the GHL record is handled manually.

## Verification page

Not built. Proposed: a public verify page keyed by an unguessable credential id, showing name, credential,
date and status, with no other personal data.
