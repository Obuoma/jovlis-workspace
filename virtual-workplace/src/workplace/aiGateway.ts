/**
 * Provider-independent AI gateway (prepared, switched OFF).
 *
 * The browser never talks to an AI provider and never holds a provider key. When enabled, calls go to a
 * server endpoint (a Supabase edge function or Worker route) that: checks the student's entitlement and
 * the current mode (no help in Assessment Mode), enforces the monthly cap of USD 2 per active student
 * server-side using lab.ai_usage, picks the configured provider, and logs usage. Until Joy supplies a key
 * and approves spend, every call returns `disabled` and the assistant uses scripted guidance instead.
 */
export interface AiRequest { purpose: 'hint' | 'explain' | 'troubleshoot' | 'colleague_reply'; app: string; context: Record<string, unknown>; prompt: string }
export type AiResponse = { ok: true; text: string; costUsd: number } | { ok: false; reason: 'disabled' | 'cap_reached' | 'not_allowed' | 'blocked_contact' | 'error'; message: string };
/** The server-side approved-data guard (lab_guard_check), passed in so the gateway stays provider-independent. */
export type GuardFn = (channel: string, text: string) => Promise<{ ok: true } | { ok: false; error: { reason: string; message: string } }>;

export const AI_GATEWAY = { enabled: false, monthlyCapUsd: 2, endpoint: null as string | null };

export async function askAi(req: AiRequest, o: { guard?: GuardFn; environment?: string } = {}): Promise<AiResponse> {
  // Assessment Centre: no AI tutor (AI-competency tasks get their own simulated application instead).
  if (o.environment === 'assessment') return { ok: false, reason: 'not_allowed', message: 'AI help is not available in the Assessment Centre.' };
  // Personal contact details and credentials never reach an AI provider: the server checks first and records a safety event.
  if (o.guard) { const g = await o.guard('ai_message', req.prompt); if (!g.ok) return { ok: false, reason: g.error.reason === 'blocked_contact' ? 'blocked_contact' : 'error', message: g.error.message }; }
  if (!AI_GATEWAY.enabled || !AI_GATEWAY.endpoint) return { ok: false, reason: 'disabled', message: 'AI help is not connected yet. Scripted guidance is shown instead.' };
  return { ok: false, reason: 'error', message: 'Not implemented until a provider is approved.' };
}
