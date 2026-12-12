# Synthetic data architecture

- **Synthetic companies and people.**
  - Stored in `lab_registry.synthetic_companies` and `synthetic_people`.
  - Dev seed: 6 companies and 24 people.
  - Every domain is under the reserved `.example` TLD (RFC 2606).
  - Phone numbers are `SIM-…` identifiers that cannot be dialled.
- **Student practice data.**
  - Stored in `lab.crm_contacts`, scoped to a practice session and a personal workspace.
  - A database check rejects any email that is not `.example`.
  - There is a per-student storage limit, set in `lab_private.settings`.
- **Reset.** `lab_reset_practice` clears one attempt's records and keeps the event history, which the validators and audit use.
- **Test users.**
  - Dev has 5 synthetic auth users with no password, all at `@jovlis-dev.example`.
  - The test suite creates throwaway users and rolls them back.
- **No real student data in dev.** Nothing was copied from production.
- **Determinism.** The seed uses fixed UUIDs, so tests and screenshots are reproducible.
