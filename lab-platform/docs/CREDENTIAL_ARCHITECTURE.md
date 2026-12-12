# Credential architecture

Status: **implemented and tested on dev with the mock GHL adapter** (integration suite, demo A). No credential
has been issued in the live GHL account. All certificate and academic/practical badge templates are
**inactive** until JOVLIS approves each one and maps its GHL template.

## Principles (directive sections 31–35, 49)

- Supabase decides eligibility from academic evidence only. No requirement type reads subscriptions, so a
  purchase can never earn a credential (tested).
- GHL issues and displays the credential using its native workflow actions; JOVLIS records the result.
- "Issued" requires a confirmation webhook or an administrator's recorded check. An accepted API request is
  not issuance (tested).
- Issued and revoked credentials are never downgraded by re-evaluation; one row per student and template
  (unique), and issuance events are idempotent (tested: no duplicate).
- Nothing is invented: a student sees only their own credential rows; development fixtures are labelled.
- No accreditation claims are made in templates or UI copy.

## Tables

| Table | Purpose |
|---|---|
| `lab_registry.credential_templates` | 45 templates: 25 certificates (5 programmes × 5 levels), 5 academic level badges, 10 practical badges, 5 community badges. Fields: kind, issuer (`ghl_workflow` or `ghl_native`), `ghl_template_ref`, `ghl_trigger_tag`, `active`, `is_test_fixture` |
| `lab_registry.credential_requirements` | Requirements per template: `lessons_completed`, `level_completed_any`, `competency`, `assessment_passed` (min %), `instructor_approval`, `ghl_native`. A trigger forbids community requirements on academic credentials and vice versa |
| `lab.student_credentials` | One per student and template: status, requirements met/total, eligibility time, sync and verification status, external ref, credential URL, revocation |
| `lab.credential_issuance_events` | Append-only issue / revoke events with idempotency keys |
| `lab.credential_sync_logs` | Every queue, delivery, confirmation and admin action |

## States

`not_eligible → in_progress → eligible → pending_issuance → issued → revoked`, and `pending_issuance → failed`
(dead-lettered delivery) `→ issued` only by admin verification. Verification status: `unverified`,
`confirmed_by_webhook`, `admin_verified`, `reconciliation_pending`.

## Functions

`lab_private.evaluate_credentials(uid)` (called from `lab_my_credentials`, and to be called after lesson and
assessment events), `apply_ghl_webhook`, `reconcile_credentials` (24 h), and admin RPCs
`lab_admin_verify_credential` (note required) and `lab_admin_revoke_credential` (reason required; queues a
GHL revoke).

See CERTIFICATE_WORKFLOWS.md, BADGE_WORKFLOWS.md, GHL_INTEGRATION.md.
