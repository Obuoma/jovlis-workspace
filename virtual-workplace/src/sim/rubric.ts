/**
 * Professional communication assessment (deterministic rules). Each criterion looks for evidence of a
 * professional behaviour expressed in many possible ways (concept families and structure, not a model
 * answer), so different good replies all score well. Measurable CRM actions are checked from records.
 * When a live AI key is configured, the AI gateway can add a contextual judgement on top; without it
 * these rules are the whole assessment and say so.
 */
import { NEEDS, SELLER } from './world';
import { PRICING_FACTS, type ReplySignals } from './responses';
import type { Criterion, Intent, Persona, ReplyEval } from './types';

export interface CrmFacts { suppressed: boolean; hasDeal: boolean; hasMeeting: boolean; hasTask: boolean; hasNote: boolean; referralAdded: boolean; stage?: string }
export interface ReplyInput {
  text: string; subject: string; persona: Persona; intent: Intent; question: string | null;
  latencyHours: number; crm: CrmFacts; studentName?: string; attempt: number;
}

const has = (t: string, words: (string | RegExp)[]) => words.some((w) => (typeof w === 'string' ? t.includes(w) : w.test(t)));
const EMPATHY = ['understand', 'appreciate', 'makes sense', 'fair point', 'completely fair', 'sorry', 'apolog', 'thank you for', 'thanks for', 'i hear you', 'totally get', 'valid concern', 'good question', 'that is fair', "that's fair", 'respect'];
const VALUE = ['save', 'saving', 'hours', 'return', 'roi', 'pays for itself', 'payback', 'reduce', 'cut', 'value', 'cost of', 'result', 'faster', '%', 'per cent', 'percent'];
const OPTIONS = ['pilot', 'trial', 'start small', 'smaller', 'phased', 'one depot', 'one site', 'flexible', 'tier', 'plan', 'package', 'no commitment', 'no-commitment', 'month to month', 'month-to-month'];
const SUPPLIER = ['alongside', 'complement', 'compare', 'comparison', 'side by side', 'side-by-side', 'what you like', 'gaps', 'no need to replace', "don't need to replace", 'do not need to replace', 'integrat', 'migration', 'switch'];
const NEXT = [/\?/, 'call', 'chat', 'meeting', 'demo', 'book', 'available', 'would you', 'shall we', 'could we', 'can we', 'invite', 'calendar', 'link', 'let me know', 'next step'];
const TIMES = /\b(mon|tue|wed|thu|fri|monday|tuesday|wednesday|thursday|friday|tomorrow)\w*\b[^.\n]{0,40}\b\d{1,2}([:.]\d{2})?\s*(am|pm)?\b|\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s*(am|pm)\b/i;
const TZ = /\b(gmt|utc|wat|eat|sast|cat|bst|lagos|nairobi|london|johannesburg|accra|your time|my time|time zone|timezone|local time)\b/i;
const REMOVED = /(removed|unsubscribed|taken you off|opted (you )?out|will not (email|contact)|won't (email|contact)|no longer (receive|email|contact)|stop(ped)? (all )?(emails|contact))/i;
const PITCH = new RegExp(`(${SELLER.product}|demo|discount|offer|features|pricing|book a call|special|reconsider|before you go)`, 'i');
const FALSE = ['guarantee', '100%', 'never fail', 'always works', 'best in the world', 'no risk', 'risk-free', 'risk free', 'instantly'];
const PRESSURE = ['today only', 'act now', 'last chance', 'limited time', 'must decide', 'before it is too late', 'hurry'];
const SLANG = [/\blol\b/i, /\bu\b/i, /\bur\b/i, /\bpls\b/i, /\bplz\b/i, /\bgonna\b/i, /\bwanna\b/i, /\bthx\b/i, /!!+/, /\?\?+/, /[\u{1F300}-\u{1FAFF}]/u];
const TYPOS = ['recieve', 'seperate', 'definately', 'occured', 'untill', ' wich ', ' teh ', ' alot ', 'thier', 'adress', 'tommorow', 'accomodate', 'begining', 'beleive', 'calender', 'goverment', 'reccomend'];
const INTRO = /(introduc|connect me|put me in touch|could you (forward|pass)|who (would|should) i|right person|best person|thank)/i;

export function signals(inp: ReplyInput): ReplySignals & { text: string } {
  const t = inp.text.toLowerCase();
  const prices = [...inp.text.matchAll(/\$\s?(\d[\d,]*)/g)].map((m) => Number(m[1].replace(/,/g, '')));
  return {
    text: t, score: 0,
    proposesTimes: TIMES.test(inp.text), mentionsTz: TZ.test(inp.text), answersQuestion: answers(t, inp.question, inp.persona),
    acknowledges: has(t, EMPATHY), offersOption: has(t, OPTIONS), confirmsRemoval: REMOVED.test(t), pitches: PITCH.test(t) && !/no (more|further) (emails|sales)/i.test(t),
    asksForIntro: INTRO.test(t), hasNextStep: has(t, NEXT), wrongPrice: prices.some((x) => x !== PRICING_FACTS.from && x > 20),
  };
}

function answers(t: string, q: string | null, p: Persona): boolean {
  switch (q) {
    case 'pricing': return /\$|price|pricing|cost|per month|budget/.test(t);
    case 'integration': return /integrat|connect|api|export|import|works with|spreadsheet|system/.test(t);
    case 'details': case 'proof': return /setup|set up|week|days|onboard|example|case|customer|similar|team|steps|cost|\$/.test(t) || p.needs.some((n) => NEEDS[n].words.some((w) => t.includes(w)));
    case 'why_switch': return has(t, SUPPLIER) || /differen|unlike|instead|gap/.test(t);
    case 'meeting_time': case 'invite': return TIMES.test(t) || /invite|invitation|calendar|link/.test(t);
    case 'time_zone': return TZ.test(t);
    case 'next_step': return has(t, NEXT);
    default: return true;
  }
}

/** Score a written reply out of 100 with criterion-level feedback. */
export function assessReply(inp: ReplyInput): Omit<ReplyEval, 'email_id' | 'persona_id' | 'contact_email' | 'at'> & { signals: ReplySignals } {
  const p = inp.persona; const raw = inp.text.trim(); const t = raw.toLowerCase();
  const s = signals(inp);
  const words = t.split(/\s+/).filter(Boolean);
  const sentences = raw.split(/(?<=[.!?])\s+/).filter((x) => x.trim().length > 1);
  const optOut = inp.intent === 'unsubscribe' || inp.intent === 'complaint';
  const objection = inp.intent === 'pricing_objection' || inp.intent === 'supplier_objection';
  const crit: Criterion[] = [];
  const add = (key: string, label: string, max: number, score: number, feedback: string) => crit.push({ key, label, max, score: Math.max(0, Math.min(max, Math.round(score))), feedback });

  // tone
  const greet = /^(hi|hello|dear|good (morning|afternoon|evening)|thank you|thanks)\b/i.test(raw);
  const signOff = /(regards|best|thanks|thank you|cheers|sincerely|warm wishes|kind regards)[,.!]?\s*\n?.{0,60}$/is.test(raw);
  const slang = SLANG.filter((re) => re.test(raw)).length; const pressure = has(t, PRESSURE);
  add('tone', 'Professional tone', 10, 10 - (greet ? 0 : 2) - (signOff ? 0 : 2) - slang * 3 - (pressure ? 4 : 0) - (raw === raw.toUpperCase() && /[A-Z]{6}/.test(raw) ? 5 : 0),
    slang ? 'Informal shorthand or repeated punctuation reads as unprofessional.' : pressure ? 'Pressure phrases damage trust.' : !greet || !signOff ? 'Open with a greeting and close with a sign-off and your name.' : 'Courteous and professional.');
  // grammar and clarity
  const lowerStarts = sentences.filter((x) => /^[a-z]/.test(x.trim())).length; const typos = TYPOS.filter((w) => ` ${t} `.includes(w)).length;
  const lowerI = (raw.match(/\si\s/g) ?? []).length; const longest = Math.max(0, ...sentences.map((x) => x.split(/\s+/).length));
  add('clarity', 'Grammar and clarity', 10, 10 - lowerStarts * 2 - typos * 2 - lowerI * 2 - (longest > 40 ? 3 : 0) - (words.length < 15 ? 4 : 0) - (words.length > 220 ? 3 : 0),
    typos || lowerStarts || lowerI ? 'Check spelling and capitalisation before sending.' : words.length < 15 ? 'Too brief to be clear; explain in two or three sentences.' : longest > 40 ? 'Break long sentences up.' : 'Clear and readable.');
  // relevance and understanding of intent
  const relevant = optOut ? s.confirmsRemoval : inp.intent === 'out_of_office' ? false : s.answersQuestion;
  add('relevance', 'Relevance', 12, relevant ? (words.length < 12 && !optOut ? 6 : 12) : optOut ? 3 : 4, relevant ? 'You answered what they actually raised.' : optOut ? 'They asked to be removed: the reply must confirm that, nothing else.' : 'The reply does not address what they asked or raised.');
  const intentOk = optOut ? s.confirmsRemoval && !s.pitches
    : inp.intent === 'appointment_request' || inp.intent === 'meeting_question' ? s.proposesTimes || /invit|calendar|book/.test(t)
    : inp.intent === 'not_interested' ? !s.pitches
    : inp.intent === 'wrong_contact' || inp.intent === 'referral' ? s.asksForIntro || /thank/.test(t)
    : inp.intent === 'future_interest' ? /(month|quarter|march|later|then|follow up|in touch|diary|remind)/.test(t) && !s.pitches
    : inp.intent === 'out_of_office' ? false
    : s.answersQuestion;
  add('intent', 'Understanding of customer intent', 12, intentOk ? 12 : 3, inp.intent === 'out_of_office' ? 'This was an automatic out-of-office reply. Nobody reads it; pause the sequence until they are back instead of replying.' : intentOk ? 'You read their intent correctly.' : intentAdvice(inp.intent));
  // personalisation
  const usesName = t.includes(p.first.toLowerCase()); const usesCompany = t.includes(p.company.toLowerCase()); const usesNeed = p.needs.some((n) => NEEDS[n].words.some((w) => t.includes(w)));
  add('personalisation', 'Personalisation', 8, optOut ? (usesName ? 8 : 6) : (usesName ? 3 : 0) + (usesCompany ? 2 : 0) + (usesNeed ? 3 : 0), optOut ? 'Short and respectful is right here.' : usesNeed ? 'You connected the reply to their situation.' : 'Refer to their business or the problem they mentioned, not just their name.');
  // accuracy
  const wrongName = /\b(hi|hello|dear)\s+([A-Z][a-z]+)/.exec(raw); const nameWrong = !!wrongName && wrongName[2].toLowerCase() !== p.first.toLowerCase() && !['there', 'team', 'all'].includes(wrongName[2].toLowerCase());
  const falseClaims = has(t, FALSE);
  add('accuracy', 'Accuracy', 6, 6 - (nameWrong ? 4 : 0) - (s.wrongPrice ? 4 : 0) - (falseClaims ? 3 : 0), nameWrong ? `You greeted them as ${wrongName![2]}; their name is ${p.first}.` : s.wrongPrice ? `The price you quoted is wrong. Pricing starts at $${PRICING_FACTS.from} ${PRICING_FACTS.unit}.` : falseClaims ? 'Avoid absolute claims ("guaranteed", "100%") you cannot support.' : 'Facts stated correctly.');
  // empathy
  add('empathy', 'Empathy', 8, s.acknowledges ? 8 : optOut || objection ? 1 : 5, s.acknowledges ? 'You acknowledged their point of view.' : optOut ? 'Acknowledge their request politely (and apologise if they were contacted after opting out).' : 'Acknowledge their situation before moving on.');
  // objection handling (only when there was an objection)
  if (objection) {
    const handled = inp.intent === 'pricing_objection' ? (s.acknowledges ? 3 : 0) + (has(t, VALUE) ? 4 : 0) + (s.offersOption ? 3 : 0) : (s.acknowledges ? 3 : 0) + (has(t, SUPPLIER) ? 4 : 0) + (!/(better than|replace|rip out|terrible|bad)/.test(t) ? 3 : 0);
    add('objection', 'Objection handling', 10, handled, handled >= 8 ? 'Acknowledged, reframed with value, and lowered the risk of a next step.' : inp.intent === 'pricing_objection' ? 'Acknowledge the budget concern, show the value (time or money saved), and offer a lower-risk start such as the pilot.' : 'Respect their current provider, ask what works and what does not, and suggest a no-pressure comparison.');
  }
  // next step
  const nextNeeded = !optOut && inp.intent !== 'not_interested' && inp.intent !== 'out_of_office';
  if (nextNeeded) add('next_step', 'Appropriate next step', 10, s.hasNextStep ? (s.proposesTimes || /invit|link|calendar/.test(t) ? 10 : 7) : 0, s.hasNextStep ? (s.proposesTimes ? 'Clear, specific next step.' : 'There is a next step; specific times make it easier to say yes.') : 'End with one clear, easy next step (a question or two time options).');
  // compliance
  add('compliance', 'Compliance', 6, optOut ? (s.pitches ? 0 : 6) : 6 - (falseClaims ? 3 : 0) - (pressure ? 3 : 0), optOut && s.pitches ? 'Selling to someone who opted out is a compliance violation.' : 'No compliance concerns in the text.');
  // preferences (channel and time zone)
  const tzNeeded = s.proposesTimes && p.tz !== 'Africa/Lagos';
  const channelOk = p.preference === 'phone' ? !/video call|zoom|teams/.test(t) || /phone|call/.test(t) : true;
  add('preferences', 'Respect for preferences', 4, 4 - (tzNeeded && !s.mentionsTz ? 2 : 0) - (channelOk ? 0 : 2) - (optOut && !s.confirmsRemoval ? 2 : 0), tzNeeded && !s.mentionsTz ? `They are in ${p.tz.split('/')[1].replace('_', ' ')}; state the time zone for any times you propose.` : channelOk ? 'Respects how and when they like to be contacted.' : 'They prefer a phone call; offer that.');
  // CRM updates (from records)
  const crmNeeded = crmExpectation(inp.intent);
  if (crmNeeded) { const ok = crmNeeded.check(inp.crm); add('crm', 'Correct CRM updates', 6, ok ? 6 : 0, ok ? 'CRM updated to match the conversation.' : crmNeeded.advice); }
  // timing
  add('timing', 'Follow-up timing', 4, inp.latencyHours <= 24 ? 4 : inp.latencyHours <= 48 ? 2 : 0, inp.latencyHours <= 24 ? 'Replied within one business day.' : `Replied after about ${Math.round(inp.latencyHours)} business-clock hours; aim for one business day.`);

  const max = crit.reduce((x, c) => x + c.max, 0); const got = crit.reduce((x, c) => x + c.score, 0);
  const score = Math.round((got / max) * 100);
  const strengths = crit.filter((c) => c.score >= c.max * 0.8).map((c) => `${c.label}: ${c.feedback}`);
  const mistakes = crit.filter((c) => c.score < c.max * 0.6).map((c) => `${c.label}: ${c.feedback}`);
  const consequences = consequencesFor(inp.intent, s, score);
  const improvements = crit.filter((c) => c.score < c.max).sort((a, b) => (b.max - b.score) - (a.max - a.score)).slice(0, 3).map((c) => c.feedback);
  return { intent: inp.intent, score, criteria: crit, strengths, mistakes, consequences, improvements, example: exampleReply(inp), attempt: inp.attempt, source: 'rules', signals: { ...s, score } };
}

function intentAdvice(i: Intent) {
  return ({
    pricing_objection: 'They raised cost. Address the budget concern directly.', supplier_objection: 'They already have a provider. Respect that and find out what is missing.',
    appointment_request: 'They asked for a meeting. Propose specific times (with time zone) or send an invitation.', meeting_question: 'Answer their scheduling question directly.',
    wrong_contact: 'They are not the right person. Thank them and ask who is.', referral: 'Thank them for the referral.', not_interested: 'They said no. Accept it politely; do not push.',
    future_interest: 'They asked you to come back later. Agree a time and set a follow-up task.', positive_interest: 'They are interested. Answer their question and propose a next step.',
    info_request: 'They asked for specific information. Give it.',
  } as Partial<Record<Intent, string>>)[i] ?? 'Re-read their message and respond to what they asked.';
}

function crmExpectation(i: Intent): { check: (f: CrmFacts) => boolean; advice: string } | null {
  switch (i) {
    case 'unsubscribe': case 'complaint': return { check: (f) => f.suppressed, advice: 'Add them to the suppression list (or mark the contact Unsubscribed) so no workflow emails them again.' };
    case 'appointment_request': case 'meeting_question': return { check: (f) => f.hasMeeting || f.hasDeal, advice: 'Create the meeting in Calendar with them as a guest, and an opportunity in the pipeline.' };
    case 'positive_interest': return { check: (f) => f.hasDeal || f.hasTask, advice: 'Create an opportunity (deal) for this interested contact.' };
    case 'future_interest': return { check: (f) => f.hasTask, advice: 'Create a dated follow-up task for when they asked you to come back.' };
    case 'referral': case 'wrong_contact': return { check: (f) => f.referralAdded || f.hasNote, advice: 'Record the referral: add the new contact or a note on this one.' };
    case 'not_interested': return { check: (f) => f.hasNote, advice: 'Note the outcome on the contact so nobody re-approaches them by mistake.' };
    default: return null;
  }
}

function consequencesFor(i: Intent, s: ReplySignals, score: number): string[] {
  const out: string[] = [];
  if ((i === 'unsubscribe' || i === 'complaint') && s.pitches) out.push('A sales pitch after an opt-out request is likely to produce a spam complaint, which lowers your domain reputation.');
  if (i === 'pricing_objection' && s.wrongPrice) out.push('Quoting the wrong price undermines trust; the prospect may drop out.');
  if (score < 55 && !['unsubscribe', 'complaint', 'out_of_office'].includes(i)) out.push('A weak reply makes it more likely the contact disengages.');
  if (score >= 75) out.push('A strong reply increases the chance the conversation moves forward (it does not guarantee it).');
  return out;
}

/** A model answer for the situation, revealed after submission (or before, in Guided Practice). */
export function exampleReply(inp: Pick<ReplyInput, 'persona' | 'intent'> & { studentName?: string }): string {
  const p = inp.persona; const me = inp.studentName ?? 'Your name'; const need = NEEDS[p.needs[0] ?? 'reporting'].label;
  const tzName = p.tz.split('/')[1].replace('_', ' ');
  const sig = `\n\nKind regards,\n${me}\n${SELLER.company}`;
  switch (inp.intent) {
    case 'pricing_objection': return `Hi ${p.first},\n\nThat is a fair concern, and I would rather you only spend money where it clearly pays back. Teams like ${p.company} usually see the value in time saved on ${need}; pricing starts at $${PRICING_FACTS.from} ${PRICING_FACTS.unit}, and we offer a ${PRICING_FACTS.pilot} on one site so you can measure the difference before committing.\n\nWould a 20-minute call on Tuesday or Wednesday at 10:00 ${tzName} time be useful to see whether the numbers work for you?${sig}`;
    case 'supplier_objection': return `Hi ${p.first},\n\nThat makes sense; switching tools is disruptive and there is no point if ${p.current_provider} is doing the job. Many teams use us alongside their current system for ${need}, where there is usually a gap.\n\nWould you be open to a short side-by-side comparison so you can judge for yourself? No obligation either way.${sig}`;
    case 'unsubscribe': case 'complaint': return `Hi ${p.first},\n\nI am sorry for the unwanted email. I have removed ${p.true_email} from all of our mailing lists and you will not hear from us again.${sig}`;
    case 'appointment_request': case 'meeting_question': return `Hi ${p.first},\n\nThank you. I have sent a calendar invitation for Wednesday at ${p.availability.from} ${tzName} time (30 minutes, ${p.preference === 'phone' ? 'by phone' : 'video call'}). If that does not suit, Thursday at the same time also works.\n\nI will send a short agenda beforehand so we use your time well.${sig}`;
    case 'wrong_contact': case 'referral': return `Hi ${p.first},\n\nThank you for letting me know${p.referral ? ` and for pointing me to ${p.referral.first}` : ''}. ${p.referral ? `I will reach out to ${p.referral.first} and mention you suggested it.` : 'Could you tell me who looks after operations software at ' + p.company + '?'} I will not contact you about this again.${sig}`;
    case 'not_interested': return `Hi ${p.first},\n\nUnderstood, thank you for replying. I will close this on my side. If things change, you know where to find us.${sig}`;
    case 'future_interest': return `Hi ${p.first},\n\nThat makes sense with everything going on. I have made a note to get back to you then, and I will keep it brief.\n\nGood luck with the busy period.${sig}`;
    case 'out_of_office': return '(No reply needed. Pause their sequence until they are back.)';
    default: return `Hi ${p.first},\n\nThanks for your reply. ${p.personality === 'analytical' ? `On your question: ${SELLER.product} connects to your existing systems through spreadsheet import or an API, so nothing needs replacing on day one.` : `Teams like ${p.company} use ${SELLER.product} to take the manual work out of ${need}.`}\n\nWould a 20-minute call on Tuesday or Wednesday at 10:00 ${tzName} time work for you?${sig}`;
  }
}
