// lecture-url (dev): ORIGINAL lecture files (PPTX / PDF) for authorised staff only.
// Students never receive original files or their URLs (Lecture Content Protection Policy, 2026-12-11);
// they view watermarked slide images through lecture-slide. lab_admin_lecture_original decides with the
// caller's own JWT (admin, academic_reviewer or instructor) and audits every attempt; only then is a
// 60-second signed URL created with the service role.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { json, requireEnv, serviceClient } from "../_shared/env.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const auth = req.headers.get("authorization");
  if (!auth) return json({ error: "not_signed_in" }, 401);
  let documentId: unknown;
  try { ({ document_id: documentId } = await req.json()); } catch { return json({ error: "bad_request" }, 400); }
  if (typeof documentId !== "string" || documentId.length !== 36) return json({ error: "bad_request" }, 400);

  const asUser = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_ANON_KEY"), { global: { headers: { authorization: auth } } });
  const { data, error } = await asUser.rpc("lab_admin_lecture_original", { p_document: documentId });
  if (error) return json({ error: "lookup_failed" }, 500);
  if (!data?.ok) return json({ error: data?.error?.reason ?? "forbidden" }, 403);

  const signed = await serviceClient().storage.from(data.bucket).createSignedUrl(data.path, 60, { download: true });
  if (signed.error) return json({ error: "sign_failed" }, 404);
  return json({ ok: true, kind: data.kind, version: data.version, signed_url: signed.data.signedUrl, ttl_seconds: 60 });
});
