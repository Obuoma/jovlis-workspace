/**
 * Campaign analytics, defined once so every screen and check uses the same numbers.
 *
 *   emails sent      = attempts that reached a mail server: inbox + spam + hard and soft bounces
 *   delivered        = inbox + spam
 *   held / blocked   = never attempted (daily limit, suppression, invalid address, restriction)
 *   contacts reached = distinct people with at least one delivered email
 *   contacts replied = distinct people who answered (out-of-office auto-replies are counted separately)
 *
 *   inbox placement  = inbox / delivered
 *   bounce rate      = (hard + soft) / emails sent
 *   reply rate       = contacts replied / contacts reached
 *
 * Rates are per contact, not per email, because a workflow can email the same person twice while a reply is
 * attached to only one of those emails. Counting per email made the reply rate drift with the number of steps.
 */
import type { Delivery } from './types';

const SENT = new Set(['inbox', 'spam', 'bounce_hard', 'bounce_soft']);
const DELIVERED = new Set(['inbox', 'spam']);
const OPT_OUT = new Set(['unsubscribe', 'complaint']);
const POSITIVE = new Set(['positive_interest', 'appointment_request', 'info_request', 'meeting_accepted']);

export interface CampaignMetrics {
  emailsSent: number; delivered: number; inbox: number; spam: number; bounced: number; hardBounced: number; softBounced: number;
  held: number; blocked: number;
  contactsReached: number; contactsReplied: number; outOfOffice: number; optOuts: number; positive: number;
  inboxPlacement: number | null; bounceRate: number | null; replyRate: number | null;
  responsesByType: [string, number][];
}

const key = (e: string) => e.trim().toLowerCase();
const ratio = (a: number, b: number) => (b ? a / b : null);

/** the last non-empty response per person (a person's latest answer is what the CRM shows) */
function responses(dl: Delivery[]) {
  const m = new Map<string, string>();
  for (const d of dl) if (d.response) m.set(key(d.email), d.response);
  return m;
}

export function campaignMetrics(dl: Delivery[]): CampaignMetrics {
  const n = (o: string) => dl.filter((d) => d.outcome === o).length;
  const sent = dl.filter((d) => SENT.has(d.outcome));
  const reached = new Set(dl.filter((d) => DELIVERED.has(d.outcome)).map((d) => key(d.email)));
  const resp = responses(dl);
  const answered = [...resp.entries()].filter(([, r]) => r !== 'out_of_office');
  const byType = answered.reduce<Record<string, number>>((a, [, r]) => ({ ...a, [r]: (a[r] ?? 0) + 1 }), {});
  const delivered = n('inbox') + n('spam');
  return {
    emailsSent: sent.length, delivered, inbox: n('inbox'), spam: n('spam'),
    bounced: n('bounce_hard') + n('bounce_soft'), hardBounced: n('bounce_hard'), softBounced: n('bounce_soft'),
    held: n('throttled'), blocked: n('blocked_suppressed') + n('blocked_invalid') + n('blocked_restricted'),
    contactsReached: reached.size, contactsReplied: answered.length,
    outOfOffice: [...resp.values()].filter((r) => r === 'out_of_office').length,
    optOuts: answered.filter(([, r]) => OPT_OUT.has(r)).length,
    positive: answered.filter(([, r]) => POSITIVE.has(r)).length,
    inboxPlacement: ratio(n('inbox'), delivered), bounceRate: ratio(n('bounce_hard') + n('bounce_soft'), sent.length), replyRate: ratio(answered.length, reached.size),
    responsesByType: Object.entries(byType).sort((a, b) => b[1] - a[1]),
  };
}

/** A/B results per variant, counting each person once under the first variant they were sent. */
export function variantMetrics(dl: Delivery[]) {
  const first = new Map<string, string>();
  for (const d of [...dl].sort((a, b) => a.at.localeCompare(b.at))) if (DELIVERED.has(d.outcome) && !first.has(key(d.email))) first.set(key(d.email), d.variant);
  const resp = responses(dl);
  const out = new Map<string, { variant: string; reached: number; replied: number; positive: number; replyRate: number | null }>();
  for (const [email, v] of first) {
    const row = out.get(v) ?? { variant: v, reached: 0, replied: 0, positive: 0, replyRate: null };
    row.reached++;
    const r = resp.get(email);
    if (r && r !== 'out_of_office') { row.replied++; if (POSITIVE.has(r)) row.positive++; }
    out.set(v, row);
  }
  return [...out.values()].map((r) => ({ ...r, replyRate: ratio(r.replied, r.reached) })).sort((a, b) => a.variant.localeCompare(b.variant));
}

export const pctOf = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);
