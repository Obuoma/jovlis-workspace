// ghl-webhook (dev). Receives issuance confirmations from the two JOVLIS DEV test workflows.
// URL: .../functions/v1/ghl-webhook?kind=badge  or  ?kind=certificate (one per workflow).
// GHL Custom Webhook actions can send a static header but cannot sign the body, so:
//   - authentication: x-jovlis-webhook-secret must equal GHL_WEBHOOK_SECRET (Vault), constant-time;
//   - replay protection, correlation, contact and template validation, single use and the
//     confirmation window are enforced in lab_integration_apply_webhook;
//   - optional "sent_at" in the body is checked against clock skew.
// Every request, accepted or rejected, is recorded and audited. Only a small allowlisted subset of
// the body is stored (no names, emails or other contact fields).
import { json, safeEqual, serviceClient, vaultSecret } from "../_shared/env.ts";

const KINDS = new Set(["badge", "certificate"]);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const kind = new URL(req.url).searchParams.get("kind") ?? "";
  if (!KINDS.has(kind)) return json({ error: "bad_request" }, 400);
  const raw = await req.text();
  if (raw.length > 16_000) return json({ error: "too_large" }, 413);

  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: "bad_request" }, 400); }

  const admin = serviceClient();
  let secret: string;
  try { secret = await vaultSecret(admin, "GHL_WEBHOOK_SECRET"); } catch { return json({ error: "unavailable" }, 503); }
  const authentic = safeEqual(req.headers.get("x-jovlis-webhook-secret") ?? "", secret);

  const str = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : null);
  const payload = {
    contact_id: str(body.contact_id, 60),
    template_name: str(body.template_name, 120),
    sent_at: str(body.sent_at, 40),
    external_ref: str(body.external_ref, 200),
    credential_url: str(body.credential_url, 500),
  };
  const { data, error } = await admin.rpc("lab_integration_apply_webhook", { p_kind: kind, p_secret_ok: authentic, p_payload: payload });
  if (error) return json({ error: "record_failed" }, 500);
  if (!authentic) return json({ received: true, result: "rejected" }, 401);
  return json({ received: true, result: data?.result ?? null, reason: data?.reason ?? null });
});
