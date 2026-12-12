# ADR 0001: Separate lab schemas, RPC-only access

Status: Accepted (dev)

**Context.** Production holds portal and CRM tables, and student access must never leak across students.

**Decision.** Use new schemas `lab_registry`, `lab` and `lab_private`, not exposed to the Data API, with RLS on and no policies. Students call `public.lab_*` SECURITY DEFINER functions that check `auth.uid()` and the entitlements.

**Consequences.**
- Production rollout only adds new schemas, and existing tables are untouched.
- All access logic lives in SQL, and SQL tests cover it.
- The advisor flags the RPCs; this is intentional.
