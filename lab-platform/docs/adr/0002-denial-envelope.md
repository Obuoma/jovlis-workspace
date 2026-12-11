# ADR 0002: Return denial envelopes instead of raising

Status: Accepted

**Decision.** Protected RPCs return `{ok:false,error:{reason,message}}`. An exception would roll back the audit row that records the denial, so the RPCs do not raise.

**Consequences.**
- Every denial is audited.
- The UI gets machine-readable reasons to show.
- Exceptions remain only for programmer errors and internal billing paths.
