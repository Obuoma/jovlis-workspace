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
export type AiResponse = { ok: true; text: string; costUsd: number } | { ok: false; reason: 'disabled' | 'cap_reached' | 'not_allowed' | 'error'; message: string };

export const AI_GATEWAY = { enabled: false, monthlyCapUsd: 2, endpoint: null as string | null };

export async function askAi(_req: AiRequest): Promise<AiResponse> {
  if (!AI_GATEWAY.enabled || !AI_GATEWAY.endpoint) return { ok: false, reason: 'disabled', message: 'AI help is not connected yet. Scripted guidance is shown instead.' };
  return { ok: false, reason: 'error', message: 'Not implemented until a provider is approved.' };
}
