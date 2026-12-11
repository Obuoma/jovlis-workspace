// lecture-url: UNTESTED, NOT DEPLOYED.
// 1. Calls public.lab_lecture_open with the caller's own JWT, so entitlement, publication status and
//    access logging are decided by the database (same rules the dev test suite checks).
// 2. Only if that succeeds, signs the private object with the service role for a short TTL.
// The service-role key never leaves this function and is never sent to the browser.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, requireEnv } from "../_shared/env.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("authorization");
  if (!auth) return json({ error: "not_signed_in" }, 401);

  let lessonId: unknown;
  try { ({ lesson_id: lessonId } = await req.json()); } catch { return json({ error: "bad_request" }, 400); }
  if (typeof lessonId !== "string" || lessonId.length > 120) return json({ error: "bad_request" }, 400);

  const url = requireEnv("SUPABASE_URL");
  const asUser = createClient(url, requireEnv("SUPABASE_ANON_KEY"), { global: { headers: { authorization: auth } } });
  const { data, error } = await asUser.rpc("lab_lecture_open", { p_lesson_id: lessonId });
  if (error) return json({ error: "lookup_failed" }, 500);
  if (!data?.ok) return json(data, 403);

  const admin = createClient(url, requireEnv("SUPABASE_SERVICE_ROLE_KEY"));
  const ttl = Math.min(Number(data.ttl_seconds) || 300, 300);
  const signed = await admin.storage.from(data.bucket).createSignedUrl(data.path, ttl);
  if (signed.error) return json({ error: "sign_failed" }, 500);

  // Watermark text is returned for the viewer to overlay; the stored PDF is not modified.
  const { path: _hidden, ...rest } = data;
  return json({ ...rest, signed_url: signed.data.signedUrl, ttl_seconds: ttl });
});
