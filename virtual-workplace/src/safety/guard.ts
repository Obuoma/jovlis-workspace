/**
 * Approved-data guard (Phase 1 safety). The SAME rules run on the server in
 * lab_private.guard_scan (migration 20261212150000_safety_foundation.sql), which is the authority:
 * the browser copy only explains a block early and protects the offline preview.
 *
 * Students may only use fictional business data supplied by JOVLIS. The guard blocks personal email
 * addresses, phone numbers, external messaging and social handles, and credentials, including common
 * disguises ("name at gmail dot com", "zero eight zero ...", "IG: @handle").
 *
 * Allowed:
 * - email domains of the fictional directory: *.example, *.test, *.invalid, example.com/net/org
 * - phone numbers that belong to the approved dataset of the workspace, or that follow the fictional
 *   directory format (a block of four zeros, e.g. +44 20 0000 0123), or reserved drama ranges
 *   (UK 07700 900xxx, US 555-01xx)
 * - vault references (vault://...) instead of secrets
 *
 * Findings never carry the matched value; only a redacted preview is kept.
 */

export type FindingKind = 'email' | 'phone' | 'social' | 'credential';
export interface Finding { kind: FindingKind; rule: string }
export interface ScanResult { blocked: boolean; findings: Finding[]; redacted: string }
export interface Allow { phoneKeys?: Set<string> }

const TLDS = 'com|net|org|io|co|ng|uk|gh|ke|za|us|info|biz|me|app|dev|ai|edu|gov|xyz|online|site|tech|email|mail|live|ca|de|fr|in|eu|africa|example|test|invalid';
const FICTIONAL_DOMAIN = /(^|\.)(example|test|invalid)$|^example\.(com|net|org)$/;
const AT = String.raw`(?:@|\s*[([{]\s*at\s*[)\]}]\s*|\s+at\s+)`;
const DOT = String.raw`(?:\.|\s*[([{]\s*dot\s*[)\]}]\s*|\s+dot\s+)`;
const EMAIL = new RegExp(String.raw`([a-z0-9][a-z0-9._%+-]*)${AT}([a-z0-9-]+(?:${DOT}[a-z0-9-]+)*${DOT}(?:${TLDS}))(?![a-z0-9-])`, 'gi');
const WORDS: Record<string, string> = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
const PHONE = /(?:\+|\b)[0-9][0-9 ().-]{7,22}[0-9]\b/g;
const SOCIAL_URL = /\b(?:wa\.me|t\.me|telegram\.me|instagram\.com|facebook\.com|fb\.com|m\.me|tiktok\.com|twitter\.com|x\.com|linkedin\.com\/in|snapchat\.com|discord\.gg|discord\.com\/users|signal\.me)\/[^\s"'<>]+/gi;
const SOCIAL_HANDLE = /\b(?:whats\s?app|telegram|insta(?:gram)?|ig|snap(?:chat)?|tik\s?tok|twitter|discord|signal|facebook|fb|threads)\b[^@\n]{0,20}@[a-z0-9._]{3,}/gi;
const SOCIAL_COLON = /\b(?:whats\s?app|telegram|insta(?:gram)?|ig|snap(?:chat)?|tik\s?tok|discord|signal)\s*[:=-]\s*@?[a-z0-9._]{3,}/gi;
const CREDENTIALS: [string, RegExp][] = [
  ['api_key', /\b(?:sk|pk|rk)_(?:live|test)_[a-z0-9_]{8,}/gi],
  ['aws_key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['github_token', /\bgh[pousr]_[A-Za-z0-9]{20,}/g],
  ['slack_token', /\bxox[abpr]-[A-Za-z0-9-]{10,}/g],
  ['google_key', /\bAIza[0-9A-Za-z_-]{30,}/g],
  ['supabase_secret', /\bsb_secret_[A-Za-z0-9_-]{10,}/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g],
  ['private_key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['password', /\b(?:password|passwd|pwd|passcode)\s*[:=]\s*[^\s,;]{4,}/gi],
  ['secret_assignment', /\b(?:api[_-]?key|secret|token|client[_-]?secret)\s*[:=]\s*(?!vault:\/\/)[A-Za-z0-9_\-./+]{12,}/gi],
];

/** Last nine digits: the same number in any format (+234 803…, 0803…, 234-803…) gives the same key. */
export const phoneKey = (digits: string) => digits.replace(/\D/g, '').slice(-9);

function phoneAllowed(digits: string, allow: Allow): boolean {
  const d = digits.replace(/\D/g, '');
  if (/0000/.test(d.slice(-8))) return true; // fictional directory format
  if (/7700900\d{3}$/.test(d) || /5550[1]\d{2}$/.test(d)) return true; // reserved drama ranges
  return !!allow.phoneKeys?.has(phoneKey(d));
}

/** Digit-like spelling: number words and o/O/l/I between digits become digits. */
function digitise(t: string): string {
  const W = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)';
  let s = t.replace(new RegExp(String.raw`\b${W}(?:[\s,.-]+${W})+\b`, 'gi'), (run) => run.split(/[\s,.-]+/).map((w) => WORDS[w.toLowerCase()]).join(''));
  for (let i = 0; i < 2; i++) s = s.replace(/(\d)[ ]?[oO][ ]?(?=\d)/g, '$10').replace(/(\d)[lI](?=\d)/g, '$11');
  return s;
}

function looksLikePhone(cand: string): boolean {
  const digits = cand.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return false;
  if (/^\d{4}-\d{2}-\d{2}/.test(cand.trim())) return false; // dates
  const groups = cand.replace(/^\+/, '').split(/[ ().-]+/).filter(Boolean);
  if (groups.length > 6) return false;
  if (groups.slice(1).some((g) => g.length < 2)) return false; // "1 2 3 4 5 6" is a list, not a number
  const lead = cand.trim()[0];
  if (lead === '+' || lead === '0' || lead === '(') return true;
  return /^1?[ .-]?\d{3}[ .-]?\d{3}[ .-]?\d{4}$/.test(cand.trim()); // US style 555 123 4567
}

export function scanText(text: string, allow: Allow = {}): ScanResult {
  const findings: Finding[] = [];
  let red = text;
  const mark = (kind: FindingKind, rule: string, value: string) => {
    findings.push({ kind, rule });
    red = red.split(value).join(`[${kind} removed]`);
  };
  for (const m of text.matchAll(EMAIL)) {
    const domain = m[2].toLowerCase().replace(new RegExp(DOT, 'gi'), '.').replace(/\s+/g, '');
    if (!FICTIONAL_DOMAIN.test(domain)) mark('email', m[0].includes('@') ? 'email' : 'email_disguised', m[0]);
  }
  for (const [rule, re] of CREDENTIALS) for (const m of text.matchAll(re)) mark('credential', rule, m[0]);
  for (const m of text.matchAll(SOCIAL_URL)) mark('social', 'social_link', m[0]);
  for (const re of [SOCIAL_HANDLE, SOCIAL_COLON]) for (const m of text.matchAll(re)) mark('social', 'social_handle', m[0]);
  const spelled = digitise(text);
  for (const m of spelled.matchAll(PHONE)) {
    if (!looksLikePhone(m[0]) || phoneAllowed(m[0], allow)) continue;
    const disguised = spelled !== text && !text.includes(m[0]);
    findings.push({ kind: 'phone', rule: disguised ? 'phone_disguised' : 'phone' });
    if (!disguised) red = red.split(m[0]).join('[phone removed]');
    else red = '[message contained a disguised phone number; text withheld]';
  }
  return { blocked: findings.length > 0, findings, redacted: red.length > 600 ? `${red.slice(0, 600)}…` : red };
}

const SKIP_KEY = /(^id$|_id$|^ids$|^at$|_at$|date|time$|^seed|hash|fingerprint|^version$|^mime$|^size$|^kind$|^type$|^status$|^ref$)/i;

/** Scans every user-facing string of a record's data (ids, timestamps and similar keys are skipped). */
export function scanData(data: unknown, allow: Allow = {}, key = ''): ScanResult {
  const parts: ScanResult[] = [];
  const walk = (v: unknown, k: string) => {
    if (typeof v === 'string') { if (!SKIP_KEY.test(k) && v.length >= 6) { const r = scanText(v, allow); if (r.blocked) parts.push(r); } }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, k));
    else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, kk);
  };
  walk(data, key);
  return { blocked: parts.length > 0, findings: parts.flatMap((p) => p.findings), redacted: parts.map((p) => p.redacted).join(' … ').slice(0, 600) };
}

const LABEL: Record<FindingKind, string> = { email: 'a personal or external email address', phone: 'a phone number that is not in the approved dataset', social: 'an external messaging or social media contact', credential: 'a password, API key or other secret' };

/** The explanation the student sees (the server sends the same wording). */
export function explain(findings: Finding[]): string {
  const kinds = [...new Set(findings.map((f) => f.kind))];
  return `Not saved: this contains ${kinds.map((k) => LABEL[k]).join(' and ')}. In the JOVLIS Lab you may only use the approved fictional business data supplied for your company (emails ending in .example, the dataset's own phone numbers, or the fictional directory format such as +44 20 0000 0123). Never share personal contact details or real credentials; store secrets as vault references. This was recorded for an administrator to review; a review is not an accusation.`;
}
