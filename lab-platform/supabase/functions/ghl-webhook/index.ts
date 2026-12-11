// ghl-webhook: UNTESTED, NOT DEPLOYED.
// GoHighLevel workflow "Webhook" actions do not sign requests (no signature support is documented),
// so this endpoint requires a shared secret header that the JOVLIS workflow sends. Anything without
// the correct secret is recorded as unsigned and can never issue a credential (apply_ghl_webhook
// rejects it). Events are idempotent on (source, external_event_id).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, requireEnv, safeEqual } from "../_shared/env.ts";

const ALLOWED_TYPES = new Set(["credential.issued", "credential.revoked", "community.access_granted", "community.access_revoked"]);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const raw = await req.text();
  if (raw.length > 32_000) return json({ error: "too_large" }, 413);

  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: "bad_request" }, 400); }
  const eventId = String(body.event_id ?? "");
  const type = String(body.type ?? "");
  if (!eventId || !ALLOWED_TYPES.has(type)) return json({ error: "bad_request" }, 400);

  const secret = requireEnv("GHL_WEBHOOK_SECRET");
  const signed = safeEqual(req.headers.get("x-jovlis-webhook-secret") ?? "", secret);

  const admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"));
  const payload = {
    contact_id: body.contact_id ?? null,
    template_key: body.template_key ?? null,
    group_key: body.group_key ?? null,
    external_ref: body.external_ref ?? null,
  };
  // lab_integration_apply_webhook: thin wrapper over lab_private.apply_ghl_webhook, granted to
  // service_role only (lab_private is not exposed to the Data API). Not yet in a migration.
  const { data, error } = await admin.rpc("lab_integration_apply_webhook", {
    p_source: "ghl", p_event_id: eventId, p_type: type, p_payload: payload, p_signature_valid: signed,
  });
  if (error) return json({ error: "record_failed" }, 500);
  return json({ received: true, result: data?.result ?? null }, signed ? 200 : 401);
});
