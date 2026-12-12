# GoHighLevel test report

Date: 11 Dec 2026.

## Tested

| What | How | Result |
|---|---|---|
| Read-only audit of the live account | LeadConnector connector, read operations only | Done (GHL_API_CAPABILITIES.md). Nothing written |
| Identity sync, credential issuance, community grants, retries, dead letters, duplicate and forged webhooks | Dev database with the **mock** adapter (`integration_suite.sql`) | 47/47 pass |
| Frontend credential/community/admin views | vitest against the offline mock | 5 new tests pass |

## Not tested (and therefore not claimed to work)

- Any call to the live GHL API from the `ghl-worker` function (no token; not deployed).
- GHL workflows issuing a certificate or badge, or granting group access (none built; workflow API disabled).
- The `ghl-webhook` and `lecture-url` functions (not deployed).
- Client portal SSO (not available via documented API).

## Plan for the first live test (needs approval)

1. Create one **test contact** with a `.example`-style address owned by JOVLIS staff.
2. Build one test badge workflow (tag → Issue Badge → Webhook).
3. Deploy the functions to **dev** with the token and secret; set `ghl_adapter = 'live'` on dev only.
4. Earn the dev test badge as a synthetic student; confirm in GHL and in the dev database; record here.
