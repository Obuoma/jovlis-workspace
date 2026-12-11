# Infrastructure audit

Read-only, 11 Dec 2026. Nothing in production was changed.

| Component | Finding | How verified |
|---|---|---|
| Supabase production (`chjj…`) | Free plan, eu-west-1. Portal tables (profiles 9, enrollments 7, programs 5, packages 5, 1 course, empty curriculum/progress tables), 58 `crm_*` tables, 12 `crm-*` edge functions (one is a Stripe webhook for CRM invoices with signature verification) | Supabase connector, read-only SQL |
| Supabase dev (`jovlis-dev`) | Free, same organisation; holds all lab and integration schemas | Created with approval |
| Free plan capacity | 2 projects, both used; dev pauses after a week idle | Org settings |
| Student portal | portal.jovlis.org / student.jovlis.org: Next.js, email+password login with sign-up; host not identifiable | Public page fetch |
| Marketing site | jovlis.org appears to be a GoHighLevel site (assets on GHL file storage); its login links to the student portal | Public page fetch |
| GoHighLevel | One location; 0 payments of any kind; workflow API disabled; prototype courses only | GHL_API_CAPABILITIES.md |
| Student payments | No live student payment integration found in Supabase, the repository or GHL | All three |
| DNS | Not inspected or changed (no DNS tool here; changes need approval) | n/a |
| Repository | `jovlis-workspace` is **public**: no secrets, curriculum text or contact data are committed | Repo settings |

Open security items found earlier (3 production fixes) remain **unapproved and unapplied**.
