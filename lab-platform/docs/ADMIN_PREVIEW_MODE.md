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
- Development database: the same rule moves into `lab_private.authorize` through an administrator-only preview setting (in progress; see IMPLEMENTATION_STATUS.md). Students cannot set it, and it never changes a real subscription, enrolment or lesson record. Each change is written to the audit log.

## What it does not do

- It does not remove student permissions globally. Ordinary students keep every lock.
- It does not let an administrator read other students' private data.
- It is not available in production. Production needs Joy's approval.

## Tests

`virtual-workplace/src/__tests__/simlab.test.tsx`: a student cannot switch it on; an administrator opens the CRM without lessons; package preview applies plan rules and can be turned off; the bar never renders for a student.
