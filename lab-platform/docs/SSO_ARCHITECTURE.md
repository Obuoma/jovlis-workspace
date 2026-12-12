# Single sign-on

Status: **investigated; not implemented. Seamless SSO is not claimed.**

- Supabase Auth stays the primary login for JOVLIS. No passwords are stored or synchronised anywhere.
- HighLevel client portal sign-in options (docs): email + password, one-time code, and **magic links** that an
  administrator generates manually in the dashboard per app and contact, which expire after 15 minutes. No
  documented API generates them.
- Therefore automated, contact-specific SSO from JOVLIS into the GHL community is **not available** with the
  documented API. Shared or hard-coded magic links are not used.

## Current approach

The Community page links to the client portal. The student signs in there with GHL's own login (one-time code
to the email that JOVLIS synchronised), so the identity matches without sharing credentials.

## If HighLevel later offers an API for login links

Edge function: verify the Supabase JWT → resolve `ghl_contact_id` → check community entitlement → request a
one-time link for that contact only → redirect, never log or store the link. To be tested before any claim.
