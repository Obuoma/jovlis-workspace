# GoHighLevel integration security

| Risk | Control | Status |
|---|---|---|
| Token leakage | Private Integration Token only as an edge function secret (`GHL_PRIVATE_INTEGRATION_TOKEN`); never in the browser, repo or database; least scopes (contacts, tags) | Designed; no token exists |
| Forged webhooks | GHL workflow webhooks are not documented as signed. Shared secret in `x-jovlis-webhook-secret`, constant-time compare; unsigned events stored but never change state | DB rules tested; function untested |
| Replay / duplicates | Unique `(source, external_event_id)`; outbox idempotency keys | Tested |
| Issuing unearned credentials | Webhook can only complete a credential already `pending_issuance` that JOVLIS queued | Tested |
| Data minimisation | Contact payload = name, email, programme tags, JOVLIS id. No passwords, scores or lesson data | Tested |
| Real communications from practice | The lab never calls GHL messaging; simulated mail and calls use `.example` data only | Phase 1 rules, tested |
| Unexpected automations | Existing workflows could not be listed; inspect before adding any live tag | Open |
| Rate limits | Back off on 429; batch of 20 per run | Written, untested |
| Students reaching integration internals | `lab_private` functions not executable by students; admin RPCs check roles | Tested |
| Privacy law | Nigeria NDPA 2023 and GAID 2025; GHL as processor needs a data processing agreement on file | Open (JOVLIS) |
