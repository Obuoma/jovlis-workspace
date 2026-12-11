# Payment provider audit

Status: **research only. No account created, nothing connected, nothing charged.** The lab uses a mock billing
adapter. Fees below are from public pages in December 2026 and must be confirmed with each provider.

## Current state

No student payments run anywhere today: GHL has 0 orders, subscriptions and transactions; production Supabase
has no student billing integration (the Stripe function serves CRM invoices only). Legacy Naira packages and
GHL one-time products are kept unchanged.

## Requirement

Monthly and annual USD subscriptions (Starter $19.99 … Mastery $99.99; 10–30% annual discounts), students
mainly in Nigeria, upgrades/downgrades, failed-payment handling, signed webhooks.

## Comparison

| | Paystack | Flutterwave | Stripe |
|---|---|---|---|
| Nigerian business can sign up | Yes | Yes | Not directly (Nigerian MoR payments are invite-only for US accounts) |
| Local card fees | 1.5% + ₦100, capped ₦2,000 | ~2%, capped ₦2,000 (third-party source) | n/a |
| International card fees | 3.9% + ₦100 | ~4.8% (third-party source) | n/a |
| Recurring billing | Plans and subscriptions: card and NG direct debit | Payment plans: card; default NGN | Full |
| USD-priced subscriptions | **Unconfirmed**; international cards settle in NGN by default, USD settlement is a pilot | **Unconfirmed**; plans default to NGN | Yes |
| Failed payments | `invoice.payment_failed`, `subscription.not_renew`, `subscription.disable` | Retries 3× at 30 min, then cancels; webhook per charge | Smart retries |
| Self-service cancel | Hosted management link | Not documented | Customer portal |
| Webhook signing | HMAC SHA-512 | Verif-hash header | Signed |

## Recommendation (provisional)

Paystack, **if** it confirms USD-priced subscriptions for this account; otherwise price in NGN at a published
rate with USD shown as reference. Decision and account creation belong to JOVLIS. The billing adapter
(`lab_private.apply_billing_event`) already accepts provider events, so switching from mock is one adapter.

Costs: transaction fees only; no monthly fee for either. Nothing activated.
