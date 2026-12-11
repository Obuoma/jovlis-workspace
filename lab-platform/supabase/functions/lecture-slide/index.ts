// lecture-slide (dev). The ONLY way a student receives lecture content: one slide image at a time.
// - Requires the student's Supabase access token; the user is verified server-side.
// - lab_lecture_slide_authorize re-checks the view session, publication and subscription/programme/level
//   entitlement on every request (so expiry revokes access immediately), applies rate limits and logs.
// - The image is read from the private lecture-slides bucket with the service role and the personalised
//   watermark (name, JOVLIS student id, copyright, personal-use notice) is burned into the pixels here,
//   so it cannot be removed in browser developer tools.
// - No storage URL, path or original file is ever sent to the browser. Responses are no-store.
import { Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { applyWatermark, type Watermark } from "../_shared/bitmapFont.ts";
import { json, serviceClient } from "../_shared/env.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cors(req: Request): Record<string, string> {
  const allowed = (Deno.env.get("LECTURE_ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin") ?? "";
  const allow = allowed.length === 0 ? "*" : allowed.includes(origin) ? origin : "null";
  return { "access-control-allow-origin": allow, "access-control-allow-headers": "authorization, apikey, content-type", "vary": "origin" };
}

Deno.serve(async (req) => {
  const c = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...c, "access-control-allow-methods": "GET" } });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const url = new URL(req.url);
  const session = url.searchParams.get("s") ?? "";
  const slide = Number(url.searchParams.get("n"));
  const thumb = url.searchParams.get("thumb") === "1";
  if (!UUID.test(session) || !Number.isInteger(slide) || slide < 1 || slide > 400) return json({ error: "bad_request" }, 400);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return new Response(JSON.stringify({ error: "not_signed_in" }), { status: 401, headers: { ...c, "content-type": "application/json" } });
  const admin = serviceClient();
  const { data: who, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !who?.user) return new Response(JSON.stringify({ error: "not_signed_in" }), { status: 401, headers: { ...c, "content-type": "application/json" } });

  const { data: grant, error } = await admin.rpc("lab_lecture_slide_authorize", { p_user: who.user.id, p_session: session, p_slide: slide, p_thumb: thumb });
  if (error) return json({ error: "authorize_failed" }, 500);
  if (!grant?.ok) {
    const reason = grant?.error?.reason ?? "forbidden";
    const status = reason === "rate_limited" ? 429 : reason === "no_such_slide" ? 404 : 403;
    return new Response(JSON.stringify({ error: reason }), { status, headers: { ...c, "content-type": "application/json", "cache-control": "no-store" } });
  }

  const file = await admin.storage.from(grant.bucket).download(grant.path);
  if (file.error || !file.data) return json({ error: "slide_unavailable" }, 404);
  const img = await Image.decode(new Uint8Array(await file.data.arrayBuffer()));
  applyWatermark(img.bitmap, img.width, img.height, grant.watermark as Watermark);
  const out = await img.encodeJPEG(thumb ? 70 : 85);

  return new Response(out, {
    status: 200,
    headers: {
      ...c,
      "content-type": "image/jpeg",
      "cache-control": "private, no-store, max-age=0",
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, noimageindex",
    },
  });
});
