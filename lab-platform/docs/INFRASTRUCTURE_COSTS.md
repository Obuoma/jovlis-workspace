# Infrastructure costs

**Spent so far: $0.** `jovlis-dev` is on the free plan. No paid service has been turned on.

## Supabase (pricing page, checked 11 Dec 2026)
- **Free plan.**
  - Limits: 2 active projects per organisation; 500 MB database per project; 50,000 monthly active users; 5 GB egress; 1 GB storage; 1-day logs.
  - Projects pause after 1 week of inactivity.
  - **The Jovlis organisation now uses both free project slots** (production and dev, confirmed in the same organisation). Dev will pause after a week without use; it can be restored from the dashboard at no cost.
- **Pro plan.**
  - $25/month, including one Micro compute instance ($10 compute credit); extra compute from $10/month.
  - Includes 100,000 MAU, 8 GB disk, 250 GB egress, daily backups kept 7 days, and no pausing.
  - The spend cap is on by default.

## Why production may need Pro later (input for Joy's decision; not done)
Production backups, no pausing, and more than 500 MB once lab events grow. **Production has not been upgraded.**

## Not provisioned (each needs approval)
Railway, Redis, Cloudflare R2, a paid AI model, and email or SMS providers for the lab. Phase 1 needs none of them.

## Payment fees
These are per transaction and depend on the provider. See SUBSCRIPTION_ARCHITECTURE.md.
