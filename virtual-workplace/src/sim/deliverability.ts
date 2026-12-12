/**
 * Domain, mailbox and deliverability consequence engine. EDUCATIONAL MODEL: it weighs several
 * contributing factors the way mailbox providers broadly do (authentication, sending history, volume
 * changes, list quality, relevance, content, complaints, opt-out compliance). It is not a reproduction of
 * any commercial provider's filtering, and no factor alone (an identical template, for instance) decides
 * the outcome. Nothing here sends real email or touches real DNS.
 */
import { rng } from './rng';
import type { Delivery, DeliveryOutcome, DnsRecord, Factor, Mailbox, Persona, SendingDomain, Suppression } from './types';

export const MODEL_NOTE = 'Simulated, educational deliverability model. It combines several factors to show cause and effect; real mailbox providers use their own, undisclosed rules.';
export const ESP = { name: 'JOVLIS Mail Relay', spfInclude: 'include:_spf.jovlismail.example', dkimSelector: 'jm1', mx: 'inbound.jovlismail.example' };

export function dkimKey(domain: string) {
  const r = rng('dkim', domain); const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let k = 'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQ'; for (let i = 0; i < 60; i++) k += A[r.int(0, A.length - 1)];
  return `${k}IDAQAB`;
}
/** The records the relay asks the student to publish for a domain. */
export function requiredRecords(domain: string): (DnsRecord & { key: 'spf' | 'dkim' | 'dmarc'; purpose: string })[] {
  return [
    { key: 'spf', type: 'TXT', host: '@', value: `v=spf1 ${ESP.spfInclude} ~all`, purpose: 'SPF lists the servers allowed to send for your domain.' },
    { key: 'dkim', type: 'TXT', host: `${ESP.dkimSelector}._domainkey`, value: `v=DKIM1; k=rsa; p=${dkimKey(domain)}`, purpose: 'DKIM signs each email so receivers can check it was not altered.' },
    { key: 'dmarc', type: 'TXT', host: '_dmarc', value: `v=DMARC1; p=none; rua=mailto:dmarc@${domain}`, purpose: 'DMARC tells receivers what to do when SPF or DKIM fail, and where to send reports.' },
  ];
}

export type AuthResult = 'pass' | 'fail' | 'missing';
export interface AuthStatus { spf: AuthResult; dkim: AuthResult; dmarc: AuthResult; problems: string[] }

export function authStatus(d: Pick<SendingDomain, 'domain' | 'records'>): AuthStatus {
  const txt = (host: string) => d.records.filter((r) => r.type === 'TXT' && norm(r.host) === norm(host)).map((r) => r.value.trim());
  const problems: string[] = [];
  const spfs = txt('@').filter((v) => /^v=spf1/i.test(v));
  let spf: AuthResult = 'missing';
  if (spfs.length > 1) { spf = 'fail'; problems.push('There are two SPF records on the root of the domain. Receivers treat that as an error: merge them into one.'); }
  else if (spfs.length === 1) {
    const v = spfs[0];
    if (!v.includes(ESP.spfInclude)) { spf = 'fail'; problems.push(`SPF does not include the relay (${ESP.spfInclude}), so mail sent through it fails SPF.`); }
    else if (/\+all/.test(v)) { spf = 'fail'; problems.push('SPF ends in +all, which lets anyone send as your domain. Use ~all or -all.'); }
    else if (!/[~-]all\s*$/.test(v)) { spf = 'fail'; problems.push('SPF must end with ~all or -all.'); }
    else spf = 'pass';
  } else problems.push('No SPF record on the root (@) of the domain.');
  const dk = txt(`${ESP.dkimSelector}._domainkey`);
  let dkim: AuthResult = 'missing';
  if (dk.length) { dkim = dk.some((v) => /v=DKIM1/i.test(v) && v.includes(`p=${dkimKey(d.domain)}`)) ? 'pass' : 'fail'; if (dkim === 'fail') problems.push('The DKIM record does not contain the exact public key from the relay (copy it again, without line breaks).'); }
  else problems.push(`No DKIM record at ${ESP.dkimSelector}._domainkey.`);
  const dm = txt('_dmarc');
  let dmarc: AuthResult = 'missing';
  if (dm.length) { dmarc = dm.some((v) => /^v=DMARC1;\s*p=(none|quarantine|reject)/i.test(v)) ? 'pass' : 'fail'; if (dmarc === 'fail') problems.push('The DMARC record must start "v=DMARC1; p=" followed by none, quarantine or reject.'); }
  else problems.push('No DMARC record at _dmarc.');
  return { spf, dkim, dmarc, problems };
}
const norm = (h: string) => h.trim().toLowerCase().replace(/\.$/, '');

export const dayOf = (iso: string) => iso.slice(0, 10);
export function mailboxAgeDays(m: Mailbox, now: string) { return Math.floor((new Date(now).getTime() - new Date(m.created_at).getTime()) / 86400000); }
/** Recommended maximum per day while a mailbox is warming up. */
export function warmupLimit(ageDays: number) { return ageDays < 7 ? 20 : ageDays < 14 ? 40 : ageDays < 28 ? 80 : 150; }

export interface Recipient { contact_id: string; email: string; persona: Persona | null; verified: 'valid' | 'invalid' | 'risky' | 'unknown' | null; suppressed: boolean; icp: number; priorMarketing: number; lastMarketingAt: string | null }
export interface BatchInput {
  seed: string; now: string; step: string; campaignId: string;
  domain: SendingDomain; mailbox: Mailbox; recipients: Recipient[];
  content: { highIssues: number; mediumIssues: number; personalised: boolean; relevance: number; hasUnsubscribe: boolean; variantOf: (contactId: string) => string };
  marketing: boolean;
}
export interface BatchResult {
  deliveries: Delivery[]; factors: Factor[]; reputationDelta: number; mailboxDelta: number;
  restrict: string | null; sentToday: number; bounceRate: number; suppressedSends: number; summary: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function evaluateBatch(b: BatchInput): BatchResult {
  const day = dayOf(b.now);
  const age = mailboxAgeDays(b.mailbox, b.now);
  const already = b.mailbox.sent_by_day[day] ?? 0;
  const auth = authStatus(b.domain);
  const factors: Factor[] = [];
  const deliveries: Delivery[] = [];
  const r = rng(b.seed, 'deliver', b.campaignId, b.step, b.now);

  if (b.domain.restricted) {
    for (const x of b.recipients) deliveries.push({ contact_id: x.contact_id, email: x.email, at: b.now, outcome: 'blocked_restricted', variant: b.content.variantOf(x.contact_id), step: b.step, marketing: b.marketing });
    return { deliveries, factors: [{ key: 'restricted', label: 'Sending restricted', impact: 0, severity: 'bad', detail: b.domain.restricted_reason ?? 'Sending from this domain is restricted until the recovery exercise is complete.' }], reputationDelta: 0, mailboxDelta: 0, restrict: null, sentToday: already, bounceRate: 0, suppressedSends: 0, summary: 'Nothing was sent: the domain is restricted.' };
  }

  // capacity for today: the mailbox's configured limit, capped by what the relay allows a new mailbox
  const hardCap = Math.max(b.mailbox.daily_limit, 0);
  let capacity = Math.max(0, hardCap - already);
  const attempt: Recipient[] = [];
  for (const x of b.recipients) {
    if (!EMAIL_RE.test(x.email)) { deliveries.push({ contact_id: x.contact_id, email: x.email, at: b.now, outcome: 'blocked_invalid', variant: '-', step: b.step, marketing: b.marketing }); continue; }
    if (capacity <= 0) { deliveries.push({ contact_id: x.contact_id, email: x.email, at: b.now, outcome: 'throttled', variant: b.content.variantOf(x.contact_id), step: b.step, marketing: b.marketing }); continue; }
    capacity--; attempt.push(x);
  }
  const n = attempt.length;
  const sentToday = already + n;

  // ---------------------------------------------------- contributing factors (each explained)
  let score = b.domain.reputation;  // starting point for placement
  let delta = 0;
  const authMissing = (['spf', 'dkim', 'dmarc'] as const).filter((k) => auth[k] !== 'pass');
  if (authMissing.length) { const imp = authMissing.length * 7; score -= imp * 1.5; delta -= authMissing.length * 2; factors.push({ key: 'auth', label: 'Authentication', impact: -imp, severity: authMissing.length >= 2 ? 'bad' : 'warn', detail: `${authMissing.map((k) => k.toUpperCase()).join(', ')} ${authMissing.length > 1 ? 'are' : 'is'} not passing. Unauthenticated mail is treated with suspicion. ${auth.problems[0] ?? ''}` }); }
  else factors.push({ key: 'auth', label: 'Authentication', impact: 0, severity: 'ok', detail: 'SPF, DKIM and DMARC all pass.' });

  const warm = warmupLimit(age);
  if (sentToday > warm) {
    const over = sentToday / warm;
    const imp = Math.min(25, Math.round(6 * over));
    score -= imp; delta -= Math.min(18, Math.round(4 * over));
    factors.push({ key: 'volume', label: 'Volume for mailbox age', impact: -imp, severity: over > 2 ? 'bad' : 'warn', detail: `${sentToday} emails today from a mailbox that is ${age} day${age === 1 ? '' : 's'} old. A mailbox this new should send about ${warm} a day and increase gradually.` });
  } else factors.push({ key: 'volume', label: 'Volume for mailbox age', impact: 0, severity: 'ok', detail: `${sentToday} today is within the ${warm}/day a ${age}-day-old mailbox can handle.` });

  const prevDays = Object.entries(b.mailbox.sent_by_day).filter(([d]) => d < day).map(([, v]) => v);
  const prevAvg = prevDays.length ? prevDays.reduce((s, v) => s + v, 0) / prevDays.length : 0;
  if (n >= 40 && prevAvg > 0 && n > prevAvg * 3) { score -= 6; delta -= 4; factors.push({ key: 'spike', label: 'Sudden increase', impact: -6, severity: 'warn', detail: `This send (${n}) is more than three times your recent daily average (${Math.round(prevAvg)}).` }); }

  const unverified = attempt.filter((x) => !x.verified).length;
  const knownBad = attempt.filter((x) => x.verified === 'invalid').length;
  if (n && (unverified / n > 0.3 || knownBad)) { const imp = knownBad ? 8 : 4; score -= imp; factors.push({ key: 'verification', label: 'Email verification', impact: -imp, severity: knownBad ? 'bad' : 'warn', detail: knownBad ? `${knownBad} address${knownBad > 1 ? 'es' : ''} your verification already marked invalid ${knownBad > 1 ? 'were' : 'was'} still sent to.` : `${Math.round((unverified / n) * 100)}% of recipients were never verified.` }); }
  else if (n) factors.push({ key: 'verification', label: 'Email verification', impact: 0, severity: 'ok', detail: 'Recipients were verified before sending.' });

  const icp = n ? attempt.reduce((s, x) => s + x.icp, 0) / n : 0;
  if (n && icp < 0.6) { const imp = Math.round((0.6 - icp) * 25); score -= imp; delta -= icp < 0.45 ? 3 : 1; factors.push({ key: 'targeting', label: 'Audience relevance', impact: -imp, severity: icp < 0.45 ? 'bad' : 'warn', detail: `Average fit with the ideal customer profile is ${Math.round(icp * 100)}%. Poorly targeted recipients ignore, delete or report email.` }); }
  else if (n) factors.push({ key: 'targeting', label: 'Audience relevance', impact: 0, severity: 'ok', detail: `Average ICP fit ${Math.round(icp * 100)}%.` });

  const c = b.content;
  const contentImpact = c.highIssues * 5 + c.mediumIssues * 2 + (c.personalised ? 0 : 4) + (c.relevance < 0.2 ? 4 : 0);
  if (contentImpact > 0) { score -= contentImpact; delta -= Math.min(6, Math.round(contentImpact / 3)); factors.push({ key: 'content', label: 'Content quality', impact: -contentImpact, severity: contentImpact >= 10 ? 'bad' : 'warn', detail: [c.highIssues ? `${c.highIssues} serious template problem${c.highIssues > 1 ? 's' : ''}` : '', c.personalised ? '' : 'nothing personal to the reader', c.relevance < 0.2 ? 'generic message that does not address their problems' : ''].filter(Boolean).join('; ') + '.' }); }
  else factors.push({ key: 'content', label: 'Content quality', impact: 0, severity: 'ok', detail: 'Relevant, personalised content with a clear next step.' });

  if (!c.hasUnsubscribe && b.marketing) { score -= 6; delta -= 4; factors.push({ key: 'unsubscribe', label: 'Opt-out', impact: -6, severity: 'bad', detail: 'No unsubscribe option. People who cannot opt out report the email as spam instead.' }); }

  const tooSoon = attempt.filter((x) => x.lastMarketingAt && new Date(b.now).getTime() - new Date(x.lastMarketingAt).getTime() < 2 * 86400000).length;
  const tooMany = attempt.filter((x) => x.priorMarketing >= 3).length;
  if (tooSoon || tooMany) { const imp = Math.min(10, tooSoon + tooMany); score -= imp; delta -= Math.min(5, Math.ceil(imp / 2)); factors.push({ key: 'frequency', label: 'Follow-up frequency', impact: -imp, severity: 'warn', detail: `${tooSoon} recipient${tooSoon === 1 ? '' : 's'} heard from you less than two days ago${tooMany ? `; ${tooMany} have already had three or more emails` : ''}.` }); }

  const suppressed = attempt.filter((x) => x.suppressed);
  if (suppressed.length) { delta -= Math.min(10, suppressed.length * 2); factors.push({ key: 'suppression', label: 'Suppression list', impact: -suppressed.length * 2, severity: 'bad', detail: `${suppressed.length} recipient${suppressed.length > 1 ? 's are' : ' is'} on your suppression list (unsubscribed or do-not-contact). Emailing them is a compliance violation.` }); }

  // ---------------------------------------------------- per-recipient outcomes
  let hard = 0;
  const pInbox = Math.max(0.05, Math.min(0.97, score / 100));
  for (const x of attempt) {
    const v = c.variantOf(x.contact_id);
    let outcome: DeliveryOutcome;
    const truth = x.persona?.mailbox ?? (x.verified === 'invalid' ? 'invalid' : 'valid');
    if (truth === 'invalid' || (x.persona && x.email.toLowerCase() !== x.persona.true_email.toLowerCase() && !x.persona.aliases.includes(x.email.toLowerCase()))) { outcome = 'bounce_hard'; hard++; }
    else if (r.chance(truth === 'role' ? 0.15 : 0.02)) outcome = 'bounce_soft';
    else outcome = r.chance(pInbox) ? 'inbox' : 'spam';
    deliveries.push({ contact_id: x.contact_id, email: x.email, at: b.now, outcome, variant: v, step: b.step, marketing: b.marketing });
  }
  const bounceRate = n ? hard / n : 0;
  if (bounceRate > 0.02) { const imp = Math.round(bounceRate * 120); delta -= Math.min(30, Math.round(bounceRate * 180)); factors.push({ key: 'bounces', label: 'Bounce rate', impact: -imp, severity: bounceRate > 0.05 ? 'bad' : 'warn', detail: `${Math.round(bounceRate * 1000) / 10}% of emails bounced (${hard} of ${n}). Above 2% signals an unverified or outdated list.` }); }
  else if (n) { factors.push({ key: 'bounces', label: 'Bounce rate', impact: 0, severity: 'ok', detail: `${Math.round(bounceRate * 1000) / 10}% bounced.` }); if (!authMissing.length && sentToday <= warm && icp >= 0.6 && contentImpact < 4) delta += 1; }

  let restrict: string | null = null;
  const reasons: string[] = [];
  if (bounceRate > 0.08) reasons.push(`a ${Math.round(bounceRate * 100)}% bounce rate`);
  if (suppressed.length >= 3) reasons.push(`${suppressed.length} emails to people who had opted out`);
  if (b.domain.reputation + delta < 35) reasons.push('domain reputation falling below 35');
  if (sentToday > warm * 2.5 && authMissing.length) reasons.push('a large volume from a new, unauthenticated mailbox');
  if (reasons.length) {
    const parts = factors.filter((f) => f.severity === 'bad').map((f) => f.label.toLowerCase());
    restrict = `Your campaign sent ${n} emails ${age < 14 ? 'from a new mailbox ' : ''}with ${parts.join(', ') || 'several problems'}. Combined with ${reasons.join(' and ')}, this has reduced your simulated domain reputation. Sending has been temporarily restricted until the recovery exercise is complete.`;
  }
  const inbox = deliveries.filter((d) => d.outcome === 'inbox').length;
  const spam = deliveries.filter((d) => d.outcome === 'spam').length;
  const throttled = deliveries.filter((d) => d.outcome === 'throttled').length;
  const summary = `${n} sent: ${inbox} inbox, ${spam} spam folder, ${hard} bounced${throttled ? `, ${throttled} held back by the daily limit` : ''}.`;
  return { deliveries, factors, reputationDelta: Math.round(delta), mailboxDelta: Math.round(delta * 1.2), restrict, sentToday, bounceRate, suppressedSends: suppressed.length, summary };
}

/**
 * Daily reputation change between sends. Recovery is gradual: a paused or clean, low-volume domain with
 * working authentication regains a few points a day; nothing restores it instantly.
 */
export function dailyReputationChange(d: SendingDomain, ctx: { sentYesterday: number; bouncesYesterday: number; complaintsYesterday: number; authOk: boolean; withinLimits: boolean }): { delta: number; reason: string } {
  if (ctx.complaintsYesterday > 0) return { delta: -Math.min(12, 4 * ctx.complaintsYesterday), reason: `${ctx.complaintsYesterday} spam complaint${ctx.complaintsYesterday > 1 ? 's' : ''}` };
  if (ctx.sentYesterday && ctx.bouncesYesterday / ctx.sentYesterday > 0.05) return { delta: -3, reason: 'continued high bounces' };
  if (!ctx.authOk) return { delta: d.reputation < 50 ? 0 : -1, reason: 'authentication still failing' };
  if (ctx.sentYesterday === 0) return { delta: d.reputation < 80 ? 3 : 0, reason: 'rest day with working authentication' };
  if (ctx.withinLimits) return { delta: d.reputation < 85 ? 2 : 0, reason: 'clean, responsible sending' };
  return { delta: -1, reason: 'volume above the recommended limit' };
}

export function isSuppressed(s: Suppression | undefined, email: string) { const e = email.trim().toLowerCase(); return !!s?.entries.some((x) => x.email.toLowerCase() === e); }

export const NEW_DOMAIN_REPUTATION = 60;
