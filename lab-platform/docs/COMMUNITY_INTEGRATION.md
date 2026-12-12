# Community integration

Status: **entitlement rules implemented and tested on dev with the mock adapter (demo E).** The existing GHL
community is not rebuilt or changed; groups were not inspected because no API lists them.

## Groups (registry, `lab_registry.community_groups`)

| Group | Rule | Kept after subscription ends |
|---|---|---|
| JOVLIS Student Community, Announcements & Events, Career & Job Opportunities, Freelancing & Business Opportunities | active student, or a graduate (issued certificate) | graduates only |
| Five programme hubs (VA, SA, DM, CR, AI) | active entitlement to that programme | no |
| Alumni Network | at least one issued certificate | **yes, never removed automatically** |

`lab_private.reconcile_community(uid)` compares what the student should have with `lab.community_memberships`
and queues `ghl.community.grant` / `ghl.community.revoke`. Memberships read `pending_grant` / `pending_revoke` until GHL confirms.

Tested: enrolled CRM student gets general + CRM hub; no access to other hubs or alumni; after graduating and
then expiring, the CRM hub is revoked, alumni and general access remain. Whether general groups should
close when a non-graduate's plan ends is a JOVLIS policy decision; today they do.

## GHL side (proposed)

Workflows triggered by tags `jovlis-community-<group>` with actions **Grant Group Access** / **Revoke Group
Access**, then a Webhook back. The native triggers "Group Access Granted/Revoked" can confirm. Needs a person
with dashboard access to confirm the actual group names in the client portal.

## Community domain (community.jovlis.org)

Not configured. HighLevel supports custom domains for the client portal with a CNAME record and automatic SSL;
the exact record values come from the GHL dashboard. **No DNS change was made** and none will be without
approval; existing jovlis.org and portal.jovlis.org records must not be touched.
