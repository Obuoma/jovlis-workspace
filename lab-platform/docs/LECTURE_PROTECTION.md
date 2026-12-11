# Lecture content protection (dev)

Implements Joy's *Mandatory Lecture Content Protection Policy* (2026-12-11). Status: **built and tested on
jovlis-dev only**. No real lecture has been published; the only lecture used is a synthetic fixture.

## What a student gets

- A view-only lecture made of individual slide images. Students never receive the original PPTX, PDF or
  HTML, a bucket name, a storage path or a signed URL.
- `public.lab_lecture_open(lesson_id)` returns a 30-minute **view session**, the slide count, the
  watermark text, reading state (last slide, bookmarks, the student's own notes) and linked Simulation Lab
  exercises. `download_allowed` is always `false`.
- Each slide is fetched from the `lecture-slide` edge function: `GET ?s=<session>&n=<slide>[&thumb=1]` with
  the student's own JWT. The response is a JPEG with `Cache-Control: no-store`, `Content-Disposition: inline`
  and `X-Content-Type-Options: nosniff`.

## Checks on every slide request (server side)

`public.lab_lecture_slide_authorize` (service role only), called by `lecture-slide` after it has verified
the JWT:

| Check | Refusal |
|---|---|
| Session exists and belongs to this user | `invalid_session` |
| Session not revoked / not expired | `session_revoked` / `session_expired` |
| Lecture still published, lesson still in the published curriculum | `not_published` (session revoked) |
| Subscription, programme and level still cover the lesson | `not_entitled` (session revoked at once) |
| Slide exists | `no_such_slide` |
| Rate: 90 slides/minute and 400 per 10 minutes per student (settings) | `rate_limited`, audit `lecture_bulk_access_suspected` |

Every request, allowed or refused, is written to `lab.lecture_access_log` with slide number and session.

## Watermark

Burned into the pixels by `lecture-slide` before the image leaves the server (`_shared/bitmapFont.ts`):

- footer band: `© JOVLIS School of Technology & Digital Careers` / `LICENSED TO: <full name> | STUDENT ID: <JV-…>` /
  `Personal educational use only. Unauthorised distribution prohibited.`
- repeated faint lines across the slide: `LICENSED TO <name> | <student id>`.

The official JOVLIS logo is shown by the viewer as an overlay (the original WebP, unchanged). It is not
burned into the image, because the edge runtime cannot fetch remote fonts or assets here; the personal text,
which is what identifies a leak, is burned in.

## Storage

Buckets `lecture-pdfs`, `lecture-sources` and `lecture-slides` are private with **no** storage policies, so
no student or anonymous request can list, read or sign an object. Only the service role inside edge
functions reads them.

## Staff access to originals

`public.lab_admin_lecture_original(document)` lets admins, academic reviewers and instructors get the
original file location; the `lecture-url` function turns it into a 60-second signed download URL. Students
get `forbidden`. Every request, allowed or refused, is audited (`lecture_original_download`).

## Download policy

`lab_registry.download_policies` holds a separate switch per resource type (certificates, badges,
portfolio, own documents, datasets, templates, worksheets, Simulation Lab exports…). A check constraint
makes it impossible to enable student downloads for any `lecture_*` type. `public.lab_download_allowed(type)`
answers for the portal.

## Honest limits

No web page can fully stop screenshots, screen recording, photographing the screen or manual copying. The
controls above make bulk extraction slow, traceable and personally attributable; they do not make copying
impossible. Hiding buttons and blocking right-click in the viewer are conveniences only, not the protection.

## Tests

- `supabase/tests/lecture_protection_suite.sql`: 29/29 on dev (rolled back).
- Live checks against the deployed functions with two synthetic users (entitled / other programme): slide and
  thumbnail served with watermark; stolen session, no token, out-of-range slide, direct storage read, public
  URL, signing as a student, bucket listing, `lecture-url` as a student, calling the service RPCs as a student
  and REST reads of `lab_registry` all refused; subscription expiry cut off the next slide and revoked the
  session.
- `integration_suite.sql` test D updated to the new semantics (no file location returned).

Rollback: `supabase/rollback/20261211210000_lecture_protection.down.sql` (restores the old signed-URL
design, which the policy forbids, so only for undoing a broken deploy).
