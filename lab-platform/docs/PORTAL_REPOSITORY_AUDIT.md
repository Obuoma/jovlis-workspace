# Portal repository audit

Status: **source not found.** The lab is built to move into the portal, but the portal's code is not in any
repository connected to this work.

## What is known

- portal.jovlis.org and student.jovlis.org serve a Next.js app (`/_next/…` assets, image optimiser, logo at
  `/logo.webp`), with an email/password login and a sign-up mode.
- It uses the production Supabase project for auth and the `profiles` / `enrollments` tables.
- Hosting provider, deployment process and repository owner are unknown.

## What is needed from JOVLIS

1. Repository access (or the name of whoever built and hosts it).
2. Hosting account (Vercel, Netlify or other) and how deployments happen.
3. Environment variable names in use (values not needed).

## If the source cannot be recovered (reconstruction plan, needs approval)

Rebuild the portal as a new Next.js app in a private repository, reusing the same Supabase Auth users (no new
accounts, no password migration), the lab `design-system` and `lab` folders, and the existing tables read-only
until migration is approved. It would be deployed to a preview URL first; **no duplicate production portal**
and no DNS change without approval.
