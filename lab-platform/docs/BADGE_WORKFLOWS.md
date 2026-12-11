# Badge workflows

Status: **one development test badge issued end to end with the mock adapter (demo A).** All production badge
templates are inactive.

| Kind | Count | Issued by | Requirements | Status |
|---|---|---|---|---|
| Academic level badges | 5 | GHL workflow, triggered by JOVLIS | Any programme's level fully completed | Inactive |
| Practical badges | 10 | GHL workflow, triggered by JOVLIS | Competencies and practical assessments: **awaiting competency mapping** | Inactive |
| Community badges | 5 | **GHL natively** (community activity) | `ghl_native` only; JOVLIS mirrors them from webhooks | Active as mirrors |
| Test fixture | 1 (dev seed) | mock adapter | competency `cr.contact_types` | Dev only |

GHL issues each badge **once per contact** (documented), which matches JOVLIS's one-row-per-student rule.

## Demo A (tested on dev)

Student completes lessons 1–4 → passes the CRM contact classification exercise → competency recorded →
`lab_my_credentials` finds the test badge eligible → `pending_issuance` + one outbox row → mock adapter upserts
the contact first, then "issues" and sends the confirmation → `issued`, `confirmed_by_webhook` → shown on the
Certificates & Badges page. Re-evaluation does not queue a second issuance.

## Before any live badge

- Approve competency mapping for each practical badge (academic reviewer).
- Create the badge in GHL and the tag-triggered workflow (same pattern as certificates).
- Activate the template.
