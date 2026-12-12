# ADR 0003: The lab lives inside the existing portal

Status: Proposed (waiting on portal source)

**Decision.** There will be no separate student portal or login. The `virtual-workplace` design system and lab client are built as plain React modules so they can be moved into the portal's Next.js app under `/lab`. Until then, the standalone Vite app is a development harness.
