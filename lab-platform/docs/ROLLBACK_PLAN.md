# Rollback plan

| Change | Where applied | How to undo | Data impact |
|---|---|---|---|
| Integration foundation migration | dev | `rollback/20261211170000_integration_foundation.down.sql` | Removes credential, community, review and lecture records; Phase 1 untouched. Non-empty lecture buckets are kept |
| Lab functions | dev | `rollback/20261211150100_lab_functions.down.sql` | none (functions only) |
| Lab foundation | dev | `rollback/20261211150000_lab_foundation.down.sql` | drops lab schemas: dev only |
| Dev seeds | dev | re-create dev from migrations | test data only |
| Frontend | branch only | revert commits on `design/virtual-workplace-foundation` | none |
| Edge functions | not deployed | n/a (if deployed: `supabase functions delete <name>` on dev) | none |
| GHL | nothing changed | n/a | none |
| Production | nothing changed | n/a | none |

## For a future production release (proposed)
- Take a database backup before applying migrations (the free plan has daily backups without point-in-time restore).
- Release behind settings: `ghl_adapter = 'mock'` and all templates inactive, so the schema can go live with no external effect.
- To stop the live integration at once: set `ghl_adapter` back to `mock` (worker stops sending; outbox keeps rows for later).
- Never roll back by removing student progress, billing history, issued credentials or audit rows: disable instead.
