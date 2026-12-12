# ADR 0004: Mock adapters for payments and AI

Status: Accepted

**Decision.** Billing and the AI assistant each sit behind one adapter. In development both are mocks: billing events go through `apply_billing_event`, and the assistant gives fixed text. Each real provider will be added behind the same interface once Joy approves it.
