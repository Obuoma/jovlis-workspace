# AI architecture

Status: **Planned. Mock only.** No paid AI service is connected or approved.

- **The assistant is a mock.** The context panel says plainly that it never calls a paid service. It will not complete graded work for the student.
- **One server-side adapter.** When approved, all model calls will go through a single Edge Function. Inputs:
  - the student's question,
  - the current exercise brief,
  - the student's own practice data, never another student's.
- **No browser keys.** The browser never holds a model key.
- **Usage metering.** Every call will write `lab.ai_usage`: user, feature, tokens and cost estimate. A per-plan monthly cap will be stored in `lab_private.settings`.
- **Guardrails:**
  - In assessment mode the assistant gives hints only.
  - It will not take actions in apps on the student's behalf.
  - It never sends anything outside the lab.
- **Provider choice and cost.** Deferred until Joy approves a provider and a budget. See INFRASTRUCTURE_COSTS.md.
