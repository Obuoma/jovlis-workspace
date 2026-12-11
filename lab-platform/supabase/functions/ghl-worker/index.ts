// ghl-worker: UNTESTED, NOT DEPLOYED, INACTIVE.
// Delivers outbox rows to the official GoHighLevel API. Refuses to run unless the database setting
// ghl_adapter = 'live' AND a Private Integration Token is configured; today ghl_adapter = 'mock'.
// Only operations that exist in the GHL API are used: contact upsert and tag add/remove. Credential
// issuance itself happens inside a GHL workflow ("Issue Certificate" / "Issue Badge" actions) that the
// tag triggers, because GHL exposes no certificate or badge API. A 2xx response here means "request
// accepted", never "credential issued": issued status comes only from the confirmation webhook.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, requireEnv } from "../_shared/env.ts";

type OutboxRow = { id: number; topic: string; user_id: string; payload: Record<string, unknown>; ghl_contact_id: string | null };

async function ghl(path: string, method: string, body?: unknown) {
  const base = Deno.env.get("GHL_API_BASE_URL") ?? "https://services.leadconnectorhq.com";
  const res = await fetch(base + path, {
    method,
    headers: {
      authorization: `Bearer ${requireEnv("GHL_PRIVATE_INTEGRATION_TOKEN")}`,
      version: "2021-07-28",
      "content-type": "application/json",
      accept: "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, body: text.slice(0, 2000) };
}

async function deliver(row: OutboxRow, locationId: string) {
  const p = row.payload;
  switch (row.topic) {
    case "ghl.contact.upsert":
      // Name, email and programme tags only. No password, score or lesson data.
      return ghl("/contacts/upsert", "POST", {
        locationId, email: p.email, firstName: p.first_name, lastName: p.last_name, tags: p.tags,
      });
    case "ghl.credential.issue":
    case "ghl.community.grant":
      return ghl(`/contacts/${row.ghl_contact_id}/tags`, "POST", { tags: [p.ghl_trigger_tag] });
    case "ghl.credential.revoke":
    case "ghl.community.revoke":
      return ghl(`/contacts/${row.ghl_contact_id}/tags`, "DELETE", { tags: [p.ghl_trigger_tag] });
    default:
      return { ok: false, status: 0, body: `unknown topic ${row.topic}` };
  }
}

Deno.serve(async (req) => {
  if (req.headers.get("authorization") !== `Bearer ${requireEnv("WORKER_INVOKE_SECRET")}`) return json({ error: "forbidden" }, 403);
  const admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"));

  const { data: mode } = await admin.rpc("lab_integration_adapter_mode");
  if (mode !== "live") return json({ skipped: true, reason: "adapter_not_live" });

  const locationId = requireEnv("GHL_LOCATION_ID");
  const { data: rows, error } = await admin.rpc("lab_integration_claim_outbox", { p_limit: 20 });
  if (error) return json({ error: "claim_failed" }, 500);

  const results = [];
  for (const row of (rows ?? []) as OutboxRow[]) {
    const r = await deliver(row, locationId);
    await admin.rpc("lab_integration_complete_outbox", { p_id: row.id, p_ok: r.ok, p_status: r.status, p_response: r.body });
    results.push({ id: row.id, ok: r.ok, status: r.status });
    if (r.status === 429) break; // respect GHL burst limit (100 requests / 10 s); retry on next run
  }
  return json({ processed: results.length, results });
});
