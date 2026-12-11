# Administrator Preview Mode

Status: Phase 0, 11 December 2026. Development preview only.

## What it does

The Simulation Lab page shows an administrator bar to JOVLIS administrators only. It has two modes:

- **Administrator Preview.** Every implemented application and feature is open, in all five programme workspaces and at all five levels, without completing lessons, assessments or buying a plan. Nothing is marked complete on the administrator's record.
- **Student Experience.** The administrator chooses a package (Starter, Professional, Advanced, Expert, Mastery) and its programmes, and sees exactly what a student on that package sees, with the same locks and messages.

A level switcher sets which level of the workspace is shown. Practice modes (Guided, Free, Workplace Simulation, Assessment) are chosen per launch and shown on every application.

## Where the decision is made

Access is decided by the lab API, not by the page:

- Offline preview: `MockLabApi.setAdminPreview()` and `setPreviewPackage()` refuse anyone whose role is not `admin`. `authorize()` returns `unlocked_by: 'admin_preview'` only while the override is on.
- Development database (migration `20261211240000_admin_preview.sql`, rollback in `rollback/`): table `lab.admin_preview` (no API access), helper `lab_private.preview()`, RPCs `lab_admin_set_preview(mode, plan, programmes)` and `lab_admin_preview_status()`.
  - Only role `admin` can set it; refusals are audited. A preview lasts 12 hours, and losing the admin role ends it at once.
  - `admin` mode: `lab_private.entitlements` returns all five programmes at Level 5 and `lab_private.authorize` allows any registered, published feature with `unlocked_by = 'admin_preview'`. Workspace membership is still enforced.
  - `student` mode: entitlements are replaced by the previewed package (allowance enforced); all normal lesson, level and competency rules apply.
  - It never creates subscriptions, enrolments or lesson progress, and never changes another user's access.

## What it does not do

- It does not remove student permissions globally. Ordinary students keep every lock.
- It does not let an administrator read other students' private data.
- It is not available in production. Production needs Joy's approval.

## Tests

`lab-platform/supabase/tests/admin_preview_suite.sql`: 29/29 on jovlis-dev (11 Dec 2026). `lab_suite.sql` still 51/51 after the change.


`virtual-workplace/src/__tests__/simlab.test.tsx`: a student cannot switch it on; an administrator opens the CRM without lessons; package preview applies plan rules and can be turned off; the bar never renders for a student.
