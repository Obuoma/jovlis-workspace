# Subscription architecture

Provider comparison: PAYMENT_PROVIDER_AUDIT.md. Subscription status is also mirrored to GoHighLevel as a contact tag (proposed; see STUDENT_IDENTITY_MAPPING.md); GHL never decides access.

Status: **mock adapter implemented and tested in dev. No provider chosen yet (awaiting Joy's decision).** No checkout links, products or live configuration were changed.

## Plans (official, USD, monthly)
Starter $19.99 (L1, 1 programme), Professional $34.99 (L2), Advanced $49.99 (L3), Expert $79.99 (L4, 3 programmes) and Mastery $99.99 (L5, all 5). Annual discounts are 10/15/20/25/30%. There is no separate Simulation Lab fee. Naira packages and the 7 GoHighLevel one-time products are **legacy**: they stay as they are and map to `legacy_entitlements`.

## Design
- Every provider sits behind one adapter that turns provider webhooks into normalised events: `subscription.created`, `invoice.paid`, `invoice.payment_failed`, `subscription.plan_changed`, `subscription.cancelled` and `subscription.expired`.
- `lab_private.apply_billing_event` is **idempotent** (keyed on the provider event id) and append-only. It handles the grace period after a failed payment, cancel at period end and expiry. Expiry removes access but keeps progress.
- Webhooks will be received by a Supabase Edge Function. It verifies the provider signature, uses the service role only on the server, and never forwards to arbitrary URLs.
- Prices shown in the UI are for display only. Amounts always come from the provider.

## What we found
- GoHighLevel location `J8DmfP0oTCJvH425XvPO` has 7 one-time products and **0 transactions**. The live processor behind the current checkout is **unconfirmed**. Joy needs to say which account currently takes the money.

## Options for recurring USD with African payers (checked 11 Dec 2026)
| Provider | Recurring | Notes |
|---|---|---|
| Paystack | Subscriptions API | Nigeria: local cards 1.5% + ₦100 (capped at ₦2,000); international cards 3.9% + ₦100. International cards are charged and settled in NGN by default; USD settlement is a pilot into a domiciliary account. |
| Flutterwave | Payment plans | Broad African coverage; recurring plans are supported; webhooks include retries. Exact USD pricing should be confirmed with sales. |
| Stripe | Billing | Needs a business entity in a supported country (for example a US LLC). Naira cards through Stripe's merchant-of-record partner are invite-only, US accounts only, with recurring support for cards. |

**Recommendation.** Use Paystack or Flutterwave as the primary processor if JOVLIS is a Nigerian entity: they cover local cards, bank transfer and USSD, and support recurring billing. Add Stripe later only if there is a foreign entity and many non-African card payers. Build dunning ourselves (retries plus reminder emails through the existing CRM, after approval), because neither African provider offers it built in. This is a recommendation, not a decision.

Sources: [Paystack pricing](https://paystack.com/pricing), [Flutterwave payment plans](https://developer.flutterwave.com/docs/recurring-payments/payment-plans), [Stripe Nigeria](https://docs.stripe.com/payments/countries/nigeria), [Paystack vs Flutterwave recurring (2026)](https://kolonell.com/en/blog/paystack-vs-flutterwave-recurring-billing-subscriptions-nigeria-2026).
