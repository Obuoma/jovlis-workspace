// Shared helpers. Secrets come only from the function environment or Supabase Vault (via a
// service-role RPC); none are hard-coded, logged or returned.
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

export function requireEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing environment variable ${name}`);
  return v;
}

export function hasEnv(name: string): boolean {
  return (Deno.env.get(name) ?? "").length > 0;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** Constant-time comparison for shared secrets. */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0 && ea.length > 0;
}

export function serviceClient(): SupabaseClient {
  return createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });
}

/** Reads a generated secret (GHL_WEBHOOK_SECRET, WORKER_INVOKE_SECRET) from Vault. Never log the result. */
export async function vaultSecret(admin: SupabaseClient, name: string): Promise<string> {
  const { data, error } = await admin.rpc("lab_integration_secret", { p_name: name });
  if (error || typeof data !== "string" || data.length < 32) throw new Error(`secret ${name} unavailable`);
  return data;
}
