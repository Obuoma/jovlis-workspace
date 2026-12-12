# JOVLIS architecture

Labels: **[built-dev]** implemented and tested on the dev project; **[written]** code exists, not tested
against the real service; **[native]** existing GoHighLevel feature (verified from HighLevel docs or API);
**[proposed]** design only.

```
                     ┌──────────── Student browser ─────────────┐
                     │ Portal (Next.js, source not located)      │
                     │  └ /lab: virtual-workplace UI  [built-dev] │
                     └───────┬───────────────────────┬──────────┘
                    Supabase JWT                 link to client portal
                             ▼                         ▼
┌──────────────── Supabase (prod: read-only; dev: lab) ───────────────┐   ┌──── GoHighLevel ─────────┐
│ Auth (single login)                                                  │   │ Contacts, tags  [native] │
│ lab_* RPCs: entitlements, curriculum, lab, progress   [built-dev]   │   │ Workflows:               │
│ Credentials, community, lesson review              [built-dev]      │   │  Issue Certificate/Badge │
│ Lecture storage (private buckets) + access log      [built-dev]     │   │  Grant/Revoke Group      │
│ integration_event_outbox ──▶ ghl-worker fn [written] ──────────────┼──▶│  Webhook action [native] │
│ integration_webhook_events ◀── ghl-webhook fn [written] ◀──────────┼───│ Communities, client      │
│ lecture-url fn (signed URLs) [written]                               │   │ portal          [native] │
│ Billing adapter: mock [built-dev]; provider [proposed]               │   └──────────────────────────┘
└──────────────────────────────────────────────────────────────────────┘
```

| Concern | System of record |
|---|---|
| Login, identity | Supabase Auth |
| Entitlements, plans | Supabase (from payment provider webhooks; mock today) |
| Curriculum, progress, assessments, competencies | Supabase |
| Credential eligibility and record | Supabase |
| Credential issuing and display | GHL native workflow actions |
| Community | GHL Communities (not rebuilt) |
| Student communications | GHL (never sent from the Simulation Lab) |
| Lectures | Supabase Storage (not duplicated into GHL courses) |

Details: SIMULATION_LAB_ARCHITECTURE.md, GHL_INTEGRATION.md, CREDENTIAL_ARCHITECTURE.md,
COMMUNITY_INTEGRATION.md, LECTURE_PUBLISHING_ENGINE.md, SUBSCRIPTION_ARCHITECTURE.md, SECURITY_ARCHITECTURE.md.
