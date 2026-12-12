# Feature permission matrix

Each lesson grants one or more feature keys (`app.feature`, 526 in total) through `lesson_permissions`. To use a feature, the student must pass `lab_private.authorize(uid, feature, workspace)`. It checks the rules below in this order and returns the first failure.

| # | Reason | Meaning |
|---|---|---|
| 1 | not_signed_in | There is no `auth.uid()`. |
| 2 | unknown_feature | The key is not in the registry. |
| 3 | no_published_curriculum | There is no published version. |
| 4 | subscription_inactive | There is no active or grace subscription and no legacy entitlement. |
| 5 | feature_not_mapped | No lesson in the published version grants this feature. |
| 6 | not_enrolled | The feature only belongs to programmes the student doesn't have. |
| 7 | level_too_low | Granting lessons are above the plan level. The response includes `required_level` and `upgrade_plan`. |
| 8 | lesson_incomplete | The student hasn't completed a granting lesson. The response includes `required_lesson`. |
| 9 | competency_missing | The feature requires a competency the student doesn't hold yet. |
| 10 | workspace_forbidden | The student is not a member of the target workspace. |

## Rules
- Entitlement is the union of the active subscription (its plan level, and its programmes for 1–3-programme plans or all 5 for Mastery) and any legacy one-time entitlements.
- **Mastery does not auto-unlock features.** It raises the level ceiling, but every feature still needs its lesson completed.
- Lessons are completed only when the student calls `lab_complete_lesson`. Opening practice never completes a lesson.
- Every denial is written to `lab.audit_logs` with the reason.
- The UI calls `lab_feature_decisions` to show lock reasons. These are for display only; every write RPC calls `gate` again on the server.
