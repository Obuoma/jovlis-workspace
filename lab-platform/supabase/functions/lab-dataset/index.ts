// lab-dataset (dev). Issues the approved dataset of a scenario workspace and registers it in the
// approved dataset registry (lab.dataset_instances) with its fingerprint and the approved contact keys.
// - Requires the student's Supabase access token; the user is verified server-side.
// - Reads the workspace's scenario and seed from the database (never from the browser) and regenerates
//   the dataset with the authorised simulation engine (dataset.js is generated from
//   virtual-workplace/src/safety/dataset.ts by `npm run build:dataset`, pinned to its commit below).
// - The approved-data guard in lab_ws_save then accepts exactly this dataset's phone numbers.
import { approvedInstance, sha256 } from "https://cdn.jsdelivr.net/gh/Obuoma/jovlis-workspace@f786293c31ff00a6e355daee1378c80fe763dfe5/lab-platform/supabase/functions/lab-dataset/dataset.js";
import { createClient } from "jsr:@supabase/supabase-js@2";

function serviceClient() {
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("missing function environment");
  return createClient(url, key, { auth: { persistSession: false } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cors(req: Request): Record<string, string> {
  const allowed = (Deno.env.get("LAB_ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin") ?? "";
  const allow = allowed.length === 0 ? "*" : allowed.includes(origin) ? origin : "null";
  return { "access-control-allow-origin": allow, "access-control-allow-headers": "authorization, apikey, content-type", "vary": "origin" };
}

Deno.serve(async (req) => {
  const c = cors(req);
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...c, "content-type": "application/json", "cache-control": "no-store" } });
  const fail = (reason: string, message: string, status = 200) => reply({ ok: false, error: { reason, message } }, status);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...c, "access-control-allow-methods": "POST" } });
  if (req.method !== "POST") return fail("method_not_allowed", "Use POST.", 405);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return fail("not_signed_in", "Sign in first.", 401);
  const admin = serviceClient();
  const { data: who, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !who?.user) return fail("not_signed_in", "Your session has expired. Sign in again; your saved work is safe.", 401);

  let body: { workspace_id?: string };
  try { body = await req.json(); } catch { return fail("bad_request", "The request could not be read.", 400); }
  if (!body.workspace_id || !UUID.test(body.workspace_id)) return fail("bad_request", "The request could not be read.", 400);

  const { data: ws, error: wsErr } = await admin.rpc("lab_dataset_workspace", { p_user: who.user.id, p_workspace: body.workspace_id });
  if (wsErr) return fail("server", "The dataset could not be issued. Try again.", 500);
  if (!ws?.ok) return reply(ws);
  if (!ws.dataset || !ws.seed) return reply({ ok: true, instance: null });

  const inst = approvedInstance(ws.scenario_key, ws.seed);
  if (!inst) return reply({ ok: true, instance: null });
  const fingerprint = await sha256(inst.canonical);
  const { data: reg, error: regErr } = await admin.rpc("lab_dataset_register_instance", {
    p_user: who.user.id, p_workspace: body.workspace_id, p_generator: inst.generator, p_fingerprint: fingerprint,
    p_rows: inst.rows - 1, p_emails: inst.emails, p_phone_keys: inst.phone_keys,
  });
  if (regErr) return fail("server", "The dataset could not be registered. Try again.", 500);
  return reply(reg);
});
