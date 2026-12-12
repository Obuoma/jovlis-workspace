/**
 * Contact behaviour and email response engine (deterministic, seeded; no AI needed).
 * A fictional contact answers according to their own profile (needs, authority, budget, provider,
 * personality, availability, time zone, opt-out status) AND the conversation so far: what they were
 * sent, how relevant and personal it was, how often they have been emailed, and how the student replied.
 */
import { rng } from './rng';
import { NEEDS, SELLER } from './world';
import type { Intent, Persona } from './types';

export const PRICING_FACTS = { from: 300, unit: 'per month for up to 20 vehicles', pilot: '30-day pilot', currency: 'USD' };

export interface PersonaReply { intent: Intent; delayHours: number; text: string; question: string | null; meta?: Record<string, unknown> }

export interface FirstTouchCtx {
  seed: string; now: string; placement: 'inbox' | 'spam'; relevance: number; personalised: boolean;
  sends: number; afterOptOut: boolean; hasUnsubscribe: boolean; followUp: boolean; duplicateSend: boolean;
}

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/** How a contact reacts to an outreach or follow-up email. */
export function respondToOutreach(p: Persona, c: FirstTouchCtx): PersonaReply {
  const r = rng(c.seed, 'reply', p.lead_id, p.state.sends, c.now);
  const none = (h = 0): PersonaReply => ({ intent: 'no_response', delayHours: h, text: '', question: null });
  if (p.ooo_until && new Date(p.ooo_until) > new Date(c.now)) return { intent: 'out_of_office', delayHours: 0.05, text: oooText(p), question: null, meta: { until: p.ooo_until } };
  // people who had opted out, or were emailed twice under two addresses, are the most likely to complain
  if (c.afterOptOut || p.do_not_contact || p.state.status === 'unsubscribed') {
    return r.chance(0.65) ? { intent: 'complaint', delayHours: r.int(1, 6), text: complaintText(p, true), question: null } : { intent: 'unsubscribe', delayHours: r.int(1, 8), text: unsubscribeText(p, true), question: null };
  }
  if (c.placement === 'spam' && !r.chance(0.08)) return none();
  if (p.mailbox === 'role') return r.chance(0.2) ? { intent: 'wrong_contact', delayHours: r.int(4, 30), text: `Hello,\n\nThis is a shared inbox. If this is a sales enquiry, please find the right person on our website rather than emailing this address.\n\n${p.company}`, question: null } : none();
  if (c.duplicateSend && r.chance(0.5)) return { intent: 'complaint', delayHours: r.int(1, 5), text: `I have now received the same email twice, at two different addresses. Please clean up your list and stop emailing me.\n\n${p.first}`, question: null };
  if (p.wrong_contact) return r.chance(0.65) ? (p.referral && r.chance(0.6)
    ? { intent: 'referral', delayHours: delay(p, r), text: referralText(p), question: null, meta: { referral: p.referral } }
    : { intent: 'wrong_contact', delayHours: delay(p, r), text: wrongContactText(p), question: null }) : none();

  const fatigue = p.state.sends >= 3 ? 0.25 : p.state.sends >= 2 ? 0.1 : 0;
  const engage = clamp(p.responsiveness * 0.45 + p.icp_fit * 0.3 + c.relevance * 0.3 + (c.personalised ? 0.08 : -0.08) - fatigue);
  const replyChance = clamp(0.06 + engage * 0.62, 0.04, 0.7);
  if (!r.chance(replyChance)) {
    // annoyed people who will not reply sometimes still opt out or complain
    if (c.relevance < 0.15 && p.icp_fit < 0.5 && r.chance(0.16 + fatigue)) return c.hasUnsubscribe || r.chance(0.5) ? { intent: 'unsubscribe', delayHours: r.int(1, 20), text: unsubscribeText(p, false), question: null } : { intent: 'complaint', delayHours: r.int(1, 10), text: complaintText(p, false), question: null };
    return none();
  }
  const fit = p.icp_fit; const rel = c.relevance;
  const w: Partial<Record<Intent, number>> = {
    positive_interest: 2 * p.intent * (0.5 + rel),
    info_request: (p.personality === 'analytical' ? 2 : 1) * (0.4 + rel),
    appointment_request: p.authority === 'decision_maker' ? 1.6 * p.intent * (0.3 + rel) : 0.3 * p.intent,
    pricing_objection: p.objections.includes('pricing') ? 1.6 : 0.3,
    supplier_objection: p.current_provider && p.current_provider !== 'spreadsheets' ? (p.objections.includes('existing_supplier') ? 1.8 : 0.6) : 0,
    future_interest: p.objections.includes('timing') ? 1.4 : 0.3,
    not_interested: (1 - fit) * 2 + (1 - rel) * 0.6,
    unsubscribe: (1 - fit) * (c.personalised ? 0.4 : 1) + fatigue * 2,
  };
  if (p.authority === 'none') w.wrong_contact = 0.8;
  const intent = r.weighted(w);
  const d = delay(p, r) * (r.chance(0.15) ? 4 : 1);   // some replies are much slower (delayed response)
  return { intent, delayHours: d, ...textFor(p, intent, r, c.followUp) };
}

function delay(p: Persona, r: ReturnType<typeof rng>) {
  const base = 1 + (1 - p.responsiveness) * 30 + r.int(0, 8);
  return Math.round(base * (p.personality === 'busy' ? 1.6 : 1) * 10) / 10;
}

function sign(p: Persona) { return p.personality === 'friendly' ? `Best wishes,\n${p.first}` : p.personality === 'direct' || p.personality === 'busy' ? p.first : `Regards,\n${p.first} ${p.last}\n${p.title}${p.title ? ', ' : ''}${p.company}`; }
const need = (p: Persona) => NEEDS[p.needs[0] ?? 'reporting'].label;

export function textFor(p: Persona, intent: Intent, r = rng('text', p.lead_id, intent), followUp = false): { text: string; question: string | null; meta?: Record<string, unknown> } {
  const hi = p.personality === 'friendly' ? 'Hi there,' : 'Hello,';
  switch (intent) {
    case 'positive_interest': return { text: `${hi}\n\n${r.pick(['Thanks for getting in touch.', 'Good timing, actually.', 'This is relevant to us.'])} ${r.pick([`We are struggling with ${need(p)} at the moment.`, `${need(p).charAt(0).toUpperCase() + need(p).slice(1)} is one of our biggest headaches this quarter.`])} ${p.personality === 'analytical' ? 'Before anything else, how does it work with the systems we already use?' : 'What would the next step look like?'}\n\n${sign(p)}`, question: p.personality === 'analytical' ? 'integration' : 'next_step' };
    case 'info_request': return { text: `${hi}\n\nCould you send a bit more detail? ${r.pick(['Specifically, how long does setup take and who needs to be involved on our side?', 'In particular, what does it cost for a team our size?', `How does it handle ${need(p)}?`])}\n\n${sign(p)}`, question: 'details' };
    case 'appointment_request': return { text: `${hi}\n\nThis looks interesting. I can do a ${p.preference === 'phone' ? 'short phone call' : '30-minute video call'} ${r.pick(['next week', 'later this week'])}. I am usually free ${dayWords(p.availability.days)} between ${p.availability.from} and ${p.availability.to} my time (${p.tz.split('/')[1].replace('_', ' ')}). Send me an invite for a time that suits.\n\n${sign(p)}`, question: 'meeting_time' };
    case 'pricing_objection': return { text: `${hi}\n\n${r.pick(['Honestly, we looked at tools like this last year and they were far too expensive for us.', 'What does this cost? Our budget for new software is very tight this year.', 'We have been burned before by software that cost more than it saved.'])}\n\n${sign(p)}`, question: 'pricing' };
    case 'supplier_objection': return { text: `${hi}\n\nThanks, but we already use ${p.current_provider} for this and switching would be a big disruption. Why would we change?\n\n${sign(p)}`, question: 'why_switch' };
    case 'not_interested': return { text: `${r.pick(['Not interested, thanks.', 'Thanks, but this is not something we need.', 'We are not looking at anything like this.'])}\n\n${p.first}`, question: null };
    case 'future_interest': return { text: `${hi}\n\nThis could be useful, but we are in the middle of ${r.pick(['our year-end', 'a warehouse move', 'a restructure'])}. Could you get back to me in ${r.pick(['about two months', 'the new quarter', 'March'])}?\n\n${sign(p)}`, question: 'later' };
    case 'unsubscribe': return { text: unsubscribeText(p, false), question: null };
    case 'complaint': return { text: complaintText(p, false), question: null };
    case 'wrong_contact': return { text: wrongContactText(p), question: null };
    case 'referral': return { text: referralText(p), question: null, meta: { referral: p.referral } };
    default: return { text: followUp ? `Thanks for following up.\n\n${p.first}` : `Thanks.\n\n${p.first}`, question: null };
  }
}

const dayWords = (days: number[]) => (days.length === 5 ? 'Monday to Friday' : days.map((d) => ['', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays'][d]).join(' and '));
function oooText(p: Persona) { const d = new Date(p.ooo_until!).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); return `[Automatic reply]\n\nThank you for your email. I am out of the office until ${d} with limited access to email. For urgent matters please contact our operations desk.\n\n${p.first} ${p.last}`; }
function unsubscribeText(p: Persona, again: boolean) { return again ? `I asked to be removed from your mailing list before. Remove me now and confirm you have done so.\n\n${p.first}` : `Please remove me from your mailing list.\n\n${p.first}`; }
function complaintText(p: Persona, optedOut: boolean) { return optedOut ? `I opted out of your emails some time ago and I am still receiving them. This is unacceptable and I have reported it. Stop contacting me.\n\n${p.first} ${p.last}` : `I never signed up for this and I do not know how you got my address. I have marked this as spam.\n\n${p.first} ${p.last}`; }
function wrongContactText(p: Persona) { return `Hello,\n\nI am not the right person for this; I do not handle ${p.industry === 'Manufacturing' ? 'production systems' : 'operations software'} decisions.\n\n${p.first}`; }
function referralText(p: Persona) { const x = p.referral!; return `Hello,\n\nThis is not my area. You should speak to ${x.first} ${x.last}, our ${x.title} (${x.email}). You can say I suggested it.\n\n${p.first}`; }

// ------------------------------------------------------------------ continuing the conversation
export interface ReplySignals {
  score: number; proposesTimes: boolean; mentionsTz: boolean; answersQuestion: boolean; acknowledges: boolean;
  offersOption: boolean; confirmsRemoval: boolean; pitches: boolean; asksForIntro: boolean; hasNextStep: boolean; wrongPrice: boolean;
}

/** The contact's next message after the student's reply, or null when the conversation ends. */
export function continueConversation(p: Persona, last: Intent, s: ReplySignals, seed: string, now: string): PersonaReply | null {
  const r = rng(seed, 'turn', p.lead_id, p.state.turns, now);
  const d = delay(p, r);
  const good = s.score >= 70; const ok = s.score >= 55;
  const sig = sign(p);
  switch (last) {
    case 'unsubscribe': case 'complaint':
      if (s.pitches) return { intent: 'complaint', delayHours: r.int(1, 4), text: `I asked you to stop and you are still trying to sell to me. I am reporting this.\n\n${p.first}`, question: null };
      return s.confirmsRemoval && r.chance(0.4) ? { intent: 'thanks', delayHours: d, text: `Thank you for confirming.\n\n${p.first}`, question: null } : null;
    case 'out_of_office': return { intent: 'out_of_office', delayHours: 0.05, text: oooText(p), question: null };
    case 'pricing_objection':
      if (s.wrongPrice) return { intent: 'not_interested', delayHours: d, text: `Your colleague's website says something different about pricing. I'll pass for now.\n\n${p.first}`, question: null };
      if (good && s.acknowledges && (s.offersOption || s.answersQuestion)) return r.chance(p.budget === 'low' ? 0.55 : 0.8) ? { intent: 'appointment_request', ...textFor(p, 'appointment_request', r), delayHours: d } : { intent: 'future_interest', ...textFor(p, 'future_interest', r), delayHours: d };
      return ok ? { intent: 'info_request', delayHours: d, text: `I still do not see how that would pay for itself for a company our size. Do you have an example from a similar business?\n\n${sig}`, question: 'proof' } : { intent: 'not_interested', ...textFor(p, 'not_interested', r), delayHours: d };
    case 'supplier_objection':
      if (good && s.acknowledges && !s.pitches) return r.chance(0.55) ? { intent: 'appointment_request', ...textFor(p, 'appointment_request', r), delayHours: d } : { intent: 'future_interest', ...textFor(p, 'future_interest', r), delayHours: d };
      return ok ? { intent: 'info_request', delayHours: d, text: `What would you do that ${p.current_provider} does not?\n\n${sig}`, question: 'why_switch' } : { intent: 'not_interested', ...textFor(p, 'not_interested', r), delayHours: d };
    case 'positive_interest': case 'info_request':
      if (good && s.hasNextStep) return s.proposesTimes && !s.mentionsTz && p.tz !== 'Africa/Lagos'
        ? { intent: 'meeting_question', delayHours: d, text: `Happy to talk. Which time zone are those times in? I am in ${p.tz.split('/')[1].replace('_', ' ')}.\n\n${p.first}`, question: 'time_zone' }
        : { intent: 'appointment_request', ...textFor(p, 'appointment_request', r), delayHours: d };
      if (ok) return { intent: 'info_request', delayHours: d, text: `Thanks. That does not quite answer my question, though. ${p.personality === 'analytical' ? 'Can you be specific about how it connects to what we use today?' : 'What would you actually need from us to get started?'}\n\n${sig}`, question: 'details' };
      return r.chance(0.5) ? null : { intent: 'not_interested', ...textFor(p, 'not_interested', r), delayHours: d };
    case 'appointment_request': case 'meeting_question':
      if (s.proposesTimes || s.hasNextStep) return { intent: 'thanks', delayHours: d, text: `Thanks, send the calendar invitation and I will accept it if the time works.\n\n${p.first}`, question: 'invite' };
      return { intent: 'meeting_question', delayHours: d, text: `So when are we meeting? Please send a proper invitation.\n\n${p.first}`, question: 'meeting_time' };
    case 'wrong_contact':
      if (s.asksForIntro && p.referral) return { intent: 'referral', ...textFor(p, 'referral', r), delayHours: d };
      return null;
    case 'not_interested': return s.pitches ? { intent: 'unsubscribe', delayHours: d, text: unsubscribeText(p, false), question: null } : null;
    case 'future_interest': return null;
    default: return null;
  }
}

/** Whether a proposed meeting suits the contact (their working days and hours, in their own time zone). */
export function meetingResponse(p: Persona, startIso: string, endIso: string, nowIso: string): { accept: boolean; text: string } {
  const loc = (iso: string) => {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: p.tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const parts = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return { dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday) + 1, hm: `${parts.hour}:${parts.minute}`, label: `${parts.weekday} ${parts.hour}:${parts.minute}` };
  };
  const s = loc(startIso); const e = loc(endIso);
  if (new Date(startIso) <= new Date(nowIso)) return { accept: false, text: `That invitation is for a time that has already passed. Could you send a new one?\n\n${p.first}` };
  if (p.ooo_until && new Date(startIso) < new Date(p.ooo_until)) return { accept: false, text: `I am out of the office then. Any time after ${new Date(p.ooo_until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })} works.\n\n${p.first}` };
  if (!p.availability.days.includes(s.dow)) return { accept: false, text: `I am not available on that day. ${dayWords(p.availability.days)} work better for me.\n\n${p.first}` };
  if (s.hm < p.availability.from || e.hm > p.availability.to) return { accept: false, text: `That is ${s.label} for me here in ${p.tz.split('/')[1].replace('_', ' ')}, outside my working hours. Could we do something between ${p.availability.from} and ${p.availability.to} my time?\n\n${p.first}` };
  return { accept: true, text: `Accepted. Speak then.\n\n${p.first}` };
}

export const SENDER_NOTE = `${SELLER.company} sells ${SELLER.product}. ${SELLER.pitch} Pricing starts at $${PRICING_FACTS.from} ${PRICING_FACTS.unit}; a ${PRICING_FACTS.pilot} is available.`;
