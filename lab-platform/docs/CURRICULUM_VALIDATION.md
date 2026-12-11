# Curriculum validation

Validator: `lab-platform/curriculum/validate.mjs` (Node, no dependencies).

```
node validate.mjs <input-dir> <output-dir>
```

It reads the 6 source files and writes `normalised.json` plus `report.json`. Both are kept outside the public repository.

## Checks that fail the import (errors)

- **Master policy**
  - The lab fee must be 0.
  - External actions must be forbidden.
  - Practice attempts must be unlimited.
- **Programme file**
  - Each of the 5 programme files must be present.
  - The programme key must match the file.
  - The lab fee must be 0.
- **Lesson counts and positions**
  - Exactly 125 lessons per programme.
  - Every module 1–25 has lessons 1–5.
  - No duplicate positions.
  - No duplicate lesson ids.
- **Lesson fields**
  - Lesson id format is `<slug>-m<module>-l<lesson>`.
  - Module and position are within range.
  - Level equals ceil(module / 5).
  - Title and application are present.
  - At least one permission key.
  - Lessons are sandbox-only, with unlimited practice.
- **Master registry agreement**
  - Every lesson is in both the master registry and the mapping file.
  - Levels agree between the two.
  - Level names are as expected.
  - The time split adds up to 100%.
  - Bridge-workshop targets exist.
- **Prerequisites**
  - Every prerequisite exists.
  - There are no cycles.

## Warnings (import allowed, version stays draft)

- `application_alias`: the application name was normalised to a registry key. **21 lessons.**
- `permission_review_required`: **all 625 lessons** are flagged. The version must stay draft until they are reviewed.
- Also checked: missing task text, a required plan that differs from the level's plan, a title that differs from the master registry, and a forward prerequisite. **None of these occurred.**

## Result on the supplied files (11 Dec 2026)

- **0 errors and 22 warnings.**
- Bundle SHA-256: `16117906…8598b`, stored on the curriculum version.
- This hash traces what is published back to exactly what was validated.

## Not caught by the validator

The validator does not check that the module number in a lesson id matches the lesson's module. In Business Automation & AI, 35 lesson ids differ from their module (for example `automation-ai-m21-l1` is placed in module 19). This was spotted during import and reported, not changed. A check should be added once Joy confirms which value is correct.
