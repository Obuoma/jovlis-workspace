// ghl-worker (dev). Delivers claimed outbox rows to the official GoHighLevel API.
// - Invoked with "authorization: Bearer <WORKER_INVOKE_SECRET>" (secret generated in Vault).
// - Does nothing unless ghl_adapter = 'live'. In test mode the database only hands out rows for the
//   allowlisted test contact and test-fixture templates, and refuses contact upserts.
// - Credential issuance = add the template's trigger tag; a GHL workflow does the issuing. A 2xx means
//   "accepted", never "issued": issued comes only from a matching confirmation webhook.
// - A timeout or network error after sending is reported as outcome "unknown" and is NOT retried, so a
//   repeated run can never add the trigger tag twice. An admin reconciles it.
// - GET ?action=health reports which secrets are present (true/false only, never values).
import { hasEnv, json, requireEnv, safeEqual, serviceClient, vaultSecret } from "../_shared/env.ts";

type Row = { id: number; topic: string; user_id: string; payload: Record<string, unknown>; ghl_contact_id: string | null; correlation_id: string | null };
type Outcome = "ok" | "retryable" | "fatal" | "unknown";

const CONTACT_ID = /^[A-Za-z0-9]{10,40}$/;

async function ghl(path: string, method: string, body: unknown): Promise<{ outcome: Outcome; status: number; note: string }> {
  const base = "https://services.leadconnectorhq.com";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(base + path, {
      method,
      signal: ctrl.signal,
      headers: {
        authorization: `Bearer ${requireEnv("GHL_PRIVATE_INTEGRATION_TOKEN")}`,
        version: "2021-07-28",
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
    });
    await res.body?.cancel();
    if (res.ok) return { outcome: "ok", status: res.status, note: "accepted" };
    if (res.status === 429 || res.status >= 500) return { outcome: "retryable", status: res.status, note: `http ${res.status}` };
    return { outcome: "fatal", status: res.status, note: `http ${res.status}` };
  } catch (_e) {
    return { outcome: "unknown", status: 0, note: "timeout_or_network_error" };
  } finally {
    clearTimeout(timer);
  }
}

async function deliver(row: Row) {
  const contact = row.ghl_contact_id ?? "";
  if (!CONTACT_ID.test(contact)) return { outcome: "fatal" as Outcome, status: 0, note: "invalid_contact_id" };
  const tag = String(row.payload.ghl_trigger_tag ?? "");
  if (!/^jovlis-[a-z0-9-]{3,60}$/.test(tag)) return { outcome: "fatal" as Outcome, status: 0, note: "invalid_tag" };
  switch (row.topic) {
    case "ghl.credential.issue":
    case "ghl.community.grant":
      // add-tags only appends; it never replaces the contact's other tags or fields.
      return ghl(`/contacts/${contact}/tags`, "POST", { tags: [tag] });
    case "ghl.community.revoke":
      return ghl(`/contacts/${contact}/tags`, "DELETE", { tags: [tag] });
    default:
      return { outcome: "fatal" as Outcome, status: 0, note: `unsupported_topic` };
  }
}

Deno.serve(async (req) => {
  const admin = serviceClient();
  let invokeSecret: string;
  try { invokeSecret = await vaultSecret(admin, "WORKER_INVOKE_SECRET"); } catch { return json({ error: "unavailable" }, 503); }
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${invokeSecret}`)) return json({ error: "forbidden" }, 403);

  const url = new URL(req.url);
  if (url.searchParams.get("action") === "health") {
    const { data: db } = await admin.rpc("lab_integration_health");
    return json({
      env_present: {
        GHL_PRIVATE_INTEGRATION_TOKEN: hasEnv("GHL_PRIVATE_INTEGRATION_TOKEN"),
        GHL_LOCATION_ID: hasEnv("GHL_LOCATION_ID"),
      },
      database: db,
    });
  }

  const { data: mode } = await admin.rpc("lab_integration_adapter_mode");
  if (mode !== "live") return json({ skipped: true, reason: "adapter_not_live" });
  if (!hasEnv("GHL_PRIVATE_INTEGRATION_TOKEN") || !hasEnv("GHL_LOCATION_ID")) return json({ skipped: true, reason: "ghl_secrets_missing" });

  const { data: rows, error } = await admin.rpc("lab_integration_claim_outbox", { p_limit: 10 });
  if (error) return json({ error: "claim_failed" }, 500);

  const results = [];
  for (const row of (rows ?? []) as Row[]) {
    const r = await deliver(row);
    await admin.rpc("lab_integration_complete_outbox", { p_id: row.id, p_outcome: r.outcome, p_status: r.status, p_response: r.note });
    results.push({ id: row.id, correlation_id: row.correlation_id, outcome: r.outcome, status: r.status });
    if (r.status === 429) break; // GHL burst limit: 100 requests / 10 s per location
  }
  return json({ processed: results.length, results });
});
