# Development status: Simulation Lab Phase 1

Updated 11 Dec 2026. All work is on branch `design/virtual-workplace-foundation` and the free `jovlis-dev` Supabase project. **Nothing has been deployed, and production (Supabase `chjjobasfphnpvmnoemt`, portal, GoHighLevel) has not been changed.**

Status vocabulary: Planned / In development / Implemented / Tested / Awaiting approval / Production-ready.

| Milestone | Scope | Status |
|---|---|---|
| 1A Environment | Free dev project, version-controlled reversible migrations, ADRs | Tested (dev) |
| 1B Curriculum registry | Validator, 6 JSON files → 625 lessons imported as **draft**, lifecycle draft→review→approved→published→archived | Tested (dev) |
| 1C Entitlements | Plans, subscriptions, legacy entitlements, `authorize` with 10 ordered reasons, Mastery does not auto-unlock | Tested (dev) |
| 1D Event engine and audit | `domain_events`, `audit_logs`, denial auditing, idempotent mock billing events | Tested (dev) |
| 1E Design foundation | Tokens, Light/Dark/System theme, shell, command palette, context panel, component states, gallery | Implemented; unit-tested |
| 1F CRM journey | Lesson → exercise → create synthetic contact → update → submit → competency feedback | Tested (database suite and offline UI); browser test against dev **blocked** (network) |
| Payments | Mock adapter only; provider not chosen | Awaiting approval (provider choice) |
| Production rollout | Portal integration, prod schema | Planned; needs approval |

## Per-milestone report

**Functionality.** See the table above and ARCHITECTURE.md.

**Files.** `lab-platform/supabase/{migrations,rollback,seed,tests}`, `lab-platform/curriculum/{validate.mjs,build_import_sql.py}`, `virtual-workplace/src/**`, `lab-platform/docs/**`.

**Migrations.** `20261211150000_lab_foundation`, `20261211150100_lab_functions` (applied to dev only; rollbacks in `supabase/rollback`).

**Tests and results.** Database suite 51/51; frontend 12/12; typecheck and production build pass. Details in TEST_REPORT.md.

**Limitations.** The frontend runs against an offline mock here because this environment cannot reach `*.supabase.co`; the Supabase client is written but not exercised end to end. Only one exercise exists (CRM contact classification). The competency mapping is provisional.

**Blockers.** See BLOCKERS.md (portal source, payment provider, reference images, curriculum review).

**Costs.** $0 so far. See INFRASTRUCTURE_COSTS.md.

**Next steps.** Locate the portal source and decide how the lab mounts into it; run the browser end-to-end test from a network that can reach dev; reviewer sign-off on CRM Level 1 content; choose a payment provider; build the next exercises.
