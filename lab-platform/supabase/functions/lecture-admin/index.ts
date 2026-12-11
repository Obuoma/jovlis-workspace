// lecture-admin (dev). Service tasks for lecture slides, invoked with "authorization: Bearer
// <WORKER_INVOKE_SECRET>" (Vault). Never callable by students.
//   POST ?action=fixture&doc=<uuid>&n=<1..12>  renders SYNTHETIC test slides (not curriculum) into the
//        private lecture-slides bucket and registers them, so the protected viewer can be tested end to end.
// Real slides come from approved decks: they are rendered from the approved PDF by the content pipeline
// and registered with lab_lecture_register_slides (same bucket and table).
import { Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { drawText, fillRect, textWidth } from "../_shared/bitmapFont.ts";
import { json, safeEqual, serviceClient, vaultSecret } from "../_shared/env.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function renderSlide(n: number, total: number, w: number, h: number) {
  const img = new Image(w, h);
  const dark = n % 2 === 1;
  img.fill(dark ? Image.rgbaToColor(8, 20, 38, 255) : Image.rgbaToColor(246, 248, 252, 255));
  const u = w / 1280;
  fillRect(img.bitmap, w, h, 0, 0, w, Math.round(10 * u), [0, 84, 199], 1);
  fillRect(img.bitmap, w, h, 0, Math.round(10 * u), Math.round(220 * u), Math.round(6 * u), [255, 196, 0], 1);
  const fg: [number, number, number] = dark ? [255, 255, 255] : [8, 20, 38];
  const big = Math.max(1, Math.round(7 * u));
  const t1 = `DEV TEST SLIDE ${n} OF ${total}`;
  drawText(img.bitmap, w, h, Math.round((w - textWidth(t1, big)) / 2), Math.round(h * 0.36), t1, big, fg, 1);
  const small = Math.max(1, Math.round(3 * u));
  const t2 = "SYNTHETIC FIXTURE - NOT CURRICULUM CONTENT";
  drawText(img.bitmap, w, h, Math.round((w - textWidth(t2, small)) / 2), Math.round(h * 0.56), t2, small, [255, 196, 0], 1);
  return await img.encode(1);
}

async function sha256(b: Uint8Array) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b))).map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const admin = serviceClient();
  let secret: string;
  try { secret = await vaultSecret(admin, "WORKER_INVOKE_SECRET"); } catch { return json({ error: "unavailable" }, 503); }
  if (!safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return json({ error: "forbidden" }, 403);

  const url = new URL(req.url);
  if (req.method !== "POST" || url.searchParams.get("action") !== "fixture") return json({ error: "bad_request" }, 400);
  const doc = url.searchParams.get("doc") ?? "";
  const n = Math.min(12, Math.max(1, Number(url.searchParams.get("n")) || 6));
  if (!UUID.test(doc)) return json({ error: "bad_request" }, 400);

  const slides = [];
  for (let i = 1; i <= n; i++) {
    const full = await renderSlide(i, n, 1280, 720);
    const thumb = await renderSlide(i, n, 320, 180);
    const path = `fixtures/${doc}/slide-${String(i).padStart(3, "0")}.png`;
    const tpath = `fixtures/${doc}/thumb-${String(i).padStart(3, "0")}.png`;
    for (const [p, b] of [[path, full], [tpath, thumb]] as const) {
      const up = await admin.storage.from("lecture-slides").upload(p, b, { contentType: "image/png", upsert: true });
      if (up.error) return json({ error: "upload_failed", detail: up.error.message }, 500);
    }
    slides.push({ slide_no: i, path, thumb_path: tpath, width: 1280, height: 720, sha256: await sha256(full) });
  }
  const { data, error } = await admin.rpc("lab_lecture_register_slides", { p_document: doc, p_slides: slides });
  if (error) return json({ error: "register_failed" }, 500);
  return json({ ok: true, registered: data?.registered ?? 0 });
});
