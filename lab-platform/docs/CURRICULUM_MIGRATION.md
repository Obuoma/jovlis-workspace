# Curriculum migration

Source: the 6 JSON files Joy supplied (5 programmes plus shared data). They are kept **outside this public repo** in the project files and the dev database only.

1. `curriculum/validate.mjs` checks structure, policy and cross-references (0 errors, 22 warnings on the supplied files) and writes a normalised bundle with a SHA-256. See CURRICULUM_VALIDATION.md.
2. `curriculum/build_import_sql.py` turns the normalised bundle into compact SQL in a directory outside the repo. It produces setup (applications, features, learning models and a **draft** version row) and one file per programme of lessons, prerequisites and permissions.
3. The SQL was applied to `jovlis-dev`. Result: 625 lessons (125 per programme), 39 applications, 526 features and 25 learning models, with 330 hours per programme.
4. The version is labelled "Curriculum 2.0-review (imported draft)" and is in state **draft**. It cannot be published until it moves through review and approved, and `lab_admin_set_curriculum_state` refuses to skip states.

## Known data issues (kept as supplied, not "fixed")
- 35 Business Automation & AI lesson ids carry a module number that differs from their position (for example `automation-ai-m21-l1` sits in module 19). The ids and the order were kept. A reviewer should confirm which is right.
- Every lesson is flagged as not yet editorially reviewed. Nothing was published.

## Legacy mapping
`legacy_curriculum_map` maps the 20 legacy portal courses to programme and level so legacy one-time purchases keep their access. Nothing legacy was deleted or migrated automatically.

## Production
No production import has been done. It will need approval, the reviewed bundle hash, and a migration window.
