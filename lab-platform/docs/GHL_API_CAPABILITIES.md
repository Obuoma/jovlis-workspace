# GoHighLevel API capabilities

Read-only audit of the JOVLIS GoHighLevel (HighLevel / LeadConnector) sub-account, 11 Dec 2026, through the
official LeadConnector MCP connector (API v2). Nothing was created, changed or sent. No contact personal data is
recorded in this repository.

Every row says how it was verified:

- **Verified (API)**: an API call was made and its response seen.
- **Verified (docs)**: stated in HighLevel's own help centre or API documentation; not exercised.
- **Not found**: no operation for it exists in the API operation registry.
- **Proposed**: JOVLIS custom integration; not built against live GHL.

## What the account holds today

| Item | Finding | Verified |
|---|---|---|
| Location | 1 sub-account (the JOVLIS location) | API |
| Contacts | 9 | API |
| Tags | 3 (follow-up, high priority, warm lead). No student, programme or credential tags exist yet | API |
| Custom fields | 12, including Program of Interest, Plan (lists **old** plan names and prices that differ from the official USD plans), simulation score fields, Lead Status, Enquiry Type | API |
| Courses (Memberships) | 11, all created 7–8 Dec 2026 and named as prototypes or clones (including a Simulation Lab course and an AI and Automation Level 1 course) | API |
| Offers | 1, a **draft** free test offer covering all five programmes | API |
| Payments | 0 subscriptions, 0 orders, 0 transactions; 0 white-label payment providers | API |
| Products | 7 one-time products (legacy; keep) | API (earlier audit) |
| Workflows | **Cannot be listed**: the API returns 403 `WORKFLOW_API_NOT_ENABLED_FOR_LOCATION` | API |
| Communities / groups | No API operation lists Communities groups. Social-planner accounts: 0 | Not found |
| Certificates / badges | No API operation exists for certificates or badges | Not found |

## Capability matrix

| Capability | Native in GHL? | API? | Use in JOVLIS |
|---|---|---|---|
| Create / update contact | Yes | Yes: contact upsert (dedupes on email/phone per location settings) | Identity sync (STUDENT_IDENTITY_MAPPING) |
| Add / remove contact tags | Yes | Yes | Triggers for credential and community workflows |
| Custom field values on contact | Yes | Yes | Store the JOVLIS student id |
| Add contact to a workflow | Yes | Yes (`add contact to workflow`), but the workflow id must be known and the workflow API is disabled here | Alternative trigger once enabled |
| Workflow action "Issue Certificate" | Yes | No direct API | Certificate issuance inside a GHL workflow (docs) |
| Workflow action "Issue Badge" (a badge is issued once per contact) | Yes | No direct API | Badge issuance inside a GHL workflow (docs) |
| Workflow triggers "Certificate Issued", "Badge Issued" | Yes | No | Fire the confirmation webhook back to JOVLIS (docs) |
| Workflow actions "Grant / Revoke Group Access" (Communities) | Yes | No direct API | Community provisioning (docs) |
| Workflow triggers "Group Access Granted / Revoked" | Yes | No | Confirmation back to JOVLIS (docs) |
| Workflow "Webhook" / custom webhook action (outbound) | Yes | n/a | Send confirmations to the `ghl-webhook` function (docs) |
| Inbound Webhook trigger | Yes, premium trigger (may be billed) | n/a | Not required by the proposed design |
| Membership course enrolment | Yes | Yes (create enrolment; list courses and offers) | Not used: lectures stay in Supabase (no duplication of course content) |
| Client Portal SSO / magic link | Yes, generated manually per app and contact in the dashboard; links expire after 15 minutes | Not documented as an API | See SSO_ARCHITECTURE |
| Webhook signatures from workflow webhooks | Not documented | n/a | Shared-secret header instead (GHL_SECURITY) |
| Rate limits | 100 requests per 10 seconds burst, 200,000 per day per location | Docs | Worker backs off on 429 |

## Consequences for the design

1. **There is no certificate or badge API.** Issuance must run inside a GHL workflow. JOVLIS triggers that
   workflow (today: by adding a tag; later: by `add contact to workflow` if the workflow API is enabled), and
   only treats a credential as issued when GHL calls back (or an administrator verifies it). This is a
   **proposed custom integration** built from native pieces.
2. **Workflows could not be inspected.** Existing automations may already react to tags or form submissions.
   Before any live tag is added, someone with dashboard access must list the existing workflows so nothing
   fires unexpectedly (for example, a welcome email to a real contact).
3. **The Plan custom field is out of date.** It should not be written by the integration until JOVLIS decides
   whether to update it to the official plans or retire it.
4. **No payments run through GHL today.** Billing can be designed without migrating live payment products.

## Open items needing someone with dashboard access

- Enable (or confirm) the workflow API for the location, or supply workflow ids.
- Create a Private Integration Token with the minimum scopes (contacts read/write, tags). Not created.
- Confirm Communities groups and whether "Grant Group Access" covers each planned group.
- Confirm the certificate and badge templates to use.
