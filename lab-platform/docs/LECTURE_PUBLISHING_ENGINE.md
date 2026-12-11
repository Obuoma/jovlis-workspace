# Lecture publishing engine

Status: **storage, review gate, access control, reading state and notes implemented and tested on dev
(demo D).** The `lecture-url` signing function is written but not deployed. **No lecture decks have been
produced**: the 625 decks are separate content work, not started.

## Pipeline

```
Author PPTX ─▶ lecture-sources bucket (private)   ─┐
Export PDF  ─▶ lecture-pdfs bucket (private)      ─┤ lab_admin_register_lecture (reviewer/admin)
                                                   ▼
lab_registry.lecture_documents  draft → under_review → approved → published → archived
                                     (publishing also requires the lesson itself to be approved)
                                                   ▼
Student ─▶ lab_lecture_open(lesson)  checks: lesson published, PDF published, entitlement to programme+level
        ─▶ lecture-url function signs the object for ≤ 300 s with the service role (never sent to browser)
        ─▶ viewer overlays a watermark (JOVLIS id · email · time); stored PDF is unchanged
```

| Table | Purpose |
|---|---|
| `lab_registry.lecture_documents` | lesson, kind (`pptx` source / `pdf` delivery), version, bucket, path, sha256, pages, review status, reviewer |
| `lab.lecture_reading_state` | last page, bookmarks per student and document |
| `lab.lecture_notes` | private notes per page |
| `lab.lecture_access_log` | every open attempt, granted or refused, with reason |

Tested on dev: students cannot register lectures; unpublished lectures cannot be opened; approval must precede
publishing; an entitled student gets bucket, path, watermark and TTL ≤ 300 s; reading position, bookmarks and
notes are restored; an unentitled student is refused and cannot write notes; attempts are logged; a lecture
links straight to its Simulation Lab exercise.

## Limits and honest caveats

- A signed URL can be shared for its lifetime; the watermark deters but cannot prevent copying. Screenshots
  cannot be prevented in a browser.
- PDF rendering in the student UI (PDF.js viewer) is not built yet.
- Deck design standards (directive sections 23–24: 17-part lesson structure, branding) apply to the content
  work. Automated checks can verify structure; they are not academic approval.
