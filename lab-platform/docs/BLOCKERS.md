# Blockers and open decisions

| # | Item | Blocks | Who |
|---|---|---|---|
| 1 | **Portal source code not found.** portal.jovlis.org and student.jovlis.org are Next.js, but neither is in a connected repository. | Mounting the lab inside the portal; production rollout | Joy: share the repository or say who hosts it |
| 2 | **Payment processor unconfirmed.** GoHighLevel shows 0 transactions. | Real billing (the mock is in place) | Joy: confirm the current processor and choose one (see PAYMENT_ARCHITECTURE) |
| 3 | **Curriculum not reviewed.** All 625 lessons are flagged. | Publishing any real lesson | Reviewer sign-off, starting with CRM Level 1 |
| 4 | **AI programme id/module mismatch** in 35 lessons. | Correct module placement for AI | Joy: confirm which is right |
| 5 | **Dashboard reference images** not received. | Visual fidelity to the intended dashboard | Joy: attach them |
| 6 | **Official logo files** not in the repository. | Final branding (a placeholder is shown) | Joy: provide SVG or PNG, light and dark |
| 7 | **3 production security fixes** not approved. | Production hardening | Joy: decide |
| 8 | **Free plan has 2 projects** and both are used. | Any further projects (for example staging) | Joy: decide on Pro later |
| 9 | **This build environment cannot reach `*.supabase.co`.** | Browser end-to-end test against dev | Run from a normal network |
