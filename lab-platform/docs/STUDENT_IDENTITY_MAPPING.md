# Student identity mapping

Status: **implemented and tested on dev (mock adapter).** Live contact creation in GHL: not done.

- Supabase Auth remains the only login for JOVLIS. No passwords are stored in, or synchronised to, GHL.
- `lab.ghl_contact_mappings`: one row per student: `user_id` (unique), `jovlis_student_id` (`JV-` + 10
  characters, stable, never reused), `ghl_contact_id` (unique, set when GHL returns it), `sync_status`,
  `last_payload_hash`, timestamps.
- `lab_private.ensure_student_identity(uid)` builds the payload: email, first and last name, and programme tags
  (`jovlis-programme-cr`, etc.) and the student id for a custom field. It **does not** include passwords,
  scores, lesson data or payment data (tested). If the payload hash is unchanged, nothing is queued (tested:
  idempotent).
- Duplicate prevention: GHL's contact upsert matches on email within the location; the mapping table's unique
  constraints prevent one GHL contact being linked to two students. If GHL returns a contact already linked
  to another student, the worker must stop and raise it for an administrator (proposed; not built).
- Existing GHL contacts: the 9 current contacts are leads, not mapped students. Nothing is linked automatically.
  A first live sync would match on verified email only.

Order of operations for a new student (directive section 28): Supabase account → find/create GHL contact →
store contact id → store JOVLIS id in a GHL custom field → profile fields → tags → enrolments → subscription
status tag → community access. Steps 1–3 and 6–7 are implemented against the mock; 4 needs a custom field
created in GHL (not done); 8–9 are covered by community reconciliation.
