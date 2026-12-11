# Security architecture

GoHighLevel-specific controls: GHL_SECURITY.md. Lecture files: private buckets, ≤ 300 s signed URLs, watermark, access log (LECTURE_PUBLISHING_ENGINE.md). New roles: `academic_reviewer` (only role that can approve lessons and publish lectures) and `integration_admin`.

## Controls in place (dev, tested)
- **One authentication system.** Supabase Auth, the same users as the portal. No new login system.
- **Deny by default.**
  - Lab schemas are not exposed to the Data API.
  - RLS is enabled with no policies.
  - Students reach data only through `public.lab_*` SECURITY DEFINER functions with `search_path=''`.
  - `anon` and `public` cannot execute them.
- **Server-side authorisation and isolation.**
  - Every RPC checks `auth.uid()`, the entitlements and session ownership.
  - The test suite proves that another student cannot list, edit, add to or submit someone else's work.
- **Audit and integrity.**
  - Denials and admin actions are written to `lab.audit_logs`.
  - Billing history and progress are append-only and never deleted.
  - Contact edits use optimistic locking (`version`), so a stale edit is refused instead of overwriting newer data.
- **No external contact.**
  - Synthetic `.example` emails and `SIM-` phone ids only.
  - No outbound webhooks.
  - The lab never calls the CRM edge function `crm-send`, which sends real email and SMS.
- **Secrets.**
  - No keys in the repository. The frontend reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the environment.
  - The service role is never sent to the browser.
- **Curriculum content.** Kept out of this **public** repository.

## Advisor findings (dev)
See TEST_REPORT.md. Both the INFO and WARN items are intentional by design. Leaked-password protection is a project setting and has not been changed.

## Production findings (not fixed)
The audit found 3 security issues in the production project. **Joy has not approved fixing them**, so production is unchanged. They are listed in the plan doc and still need a decision.

## Still to do before production
- Rate limits on the write RPCs.
- An Edge Function webhook with signature checks.
- A penetration-style review of the RPC surface.
- A dependency audit in CI.
