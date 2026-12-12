// 5x7 bitmap font used to burn watermark text into slide pixels on the server. Upper-case ASCII only;
// accents are stripped and unknown characters become '?'. No font file or network fetch is needed.
const G: Record<string, number[]> = {
  A:[14,17,17,31,17,17,17],B:[30,17,17,30,17,17,30],C:[14,17,16,16,16,17,14],D:[30,17,17,17,17,17,30],
  E:[31,16,16,30,16,16,31],F:[31,16,16,30,16,16,16],G:[14,17,16,23,17,17,15],H:[17,17,17,31,17,17,17],
  I:[14,4,4,4,4,4,14],J:[7,2,2,2,2,18,12],K:[17,18,20,24,20,18,17],L:[16,16,16,16,16,16,31],
  M:[17,27,21,21,17,17,17],N:[17,17,25,21,19,17,17],O:[14,17,17,17,17,17,14],P:[30,17,17,30,16,16,16],
  Q:[14,17,17,17,21,18,13],R:[30,17,17,30,20,18,17],S:[15,16,16,14,1,1,30],T:[31,4,4,4,4,4,4],
  U:[17,17,17,17,17,17,14],V:[17,17,17,17,17,10,4],W:[17,17,17,21,21,21,10],X:[17,17,10,4,10,17,17],
  Y:[17,17,17,10,4,4,4],Z:[31,1,2,4,8,16,31],
  "0":[14,17,19,21,25,17,14],"1":[4,12,4,4,4,4,14],"2":[14,17,1,2,4,8,31],"3":[31,2,4,2,1,17,14],
  "4":[2,6,10,18,31,2,2],"5":[31,16,30,1,1,17,14],"6":[6,8,16,30,17,17,14],"7":[31,1,2,4,8,8,8],
  "8":[14,17,17,14,17,17,14],"9":[14,17,17,15,1,2,12],
  " ":[0,0,0,0,0,0,0],".":[0,0,0,0,0,12,12],":":[0,12,12,0,12,12,0],"-":[0,0,0,31,0,0,0],
  "(":[2,4,8,8,8,4,2],")":[8,4,2,2,2,4,8],"&":[12,18,20,8,21,18,13],"/":[0,1,2,4,8,16,0],
  "@":[14,17,1,13,21,21,14],",":[0,0,0,0,12,4,8],"'":[12,4,8,0,0,0,0],"_":[0,0,0,0,0,0,31],
  "#":[10,10,31,10,31,10,10],"|":[4,4,4,4,4,4,4],"?":[14,17,1,2,4,0,4],
};

export function normalise(text: string): string {
  return text.replace(/©/g, "(C)").replace(/·/g, "|").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
}

export function textWidth(text: string, scale: number): number {
  return normalise(text).length * 6 * scale;
}

/** Alpha-blends text into an RGBA bitmap in place. */
export function drawText(bmp: Uint8ClampedArray | Uint8Array, w: number, h: number, x0: number, y0: number,
  text: string, scale: number, rgb: [number, number, number], alpha: number) {
  const s = normalise(text);
  for (let i = 0; i < s.length; i++) {
    const g = G[s[i]] ?? G["?"];
    const cx = x0 + i * 6 * scale;
    if (cx > w) break;
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (!((g[row] >> (4 - col)) & 1)) continue;
        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
          const x = cx + col * scale + dx, y = y0 + row * scale + dy;
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const p = (y * w + x) * 4;
          bmp[p] = bmp[p] * (1 - alpha) + rgb[0] * alpha;
          bmp[p + 1] = bmp[p + 1] * (1 - alpha) + rgb[1] * alpha;
          bmp[p + 2] = bmp[p + 2] * (1 - alpha) + rgb[2] * alpha;
        }
      }
    }
  }
}

/** Darkens/lightens a rectangle (used for the footer band). */
export function fillRect(bmp: Uint8ClampedArray | Uint8Array, w: number, h: number, x0: number, y0: number, rw: number, rh: number,
  rgb: [number, number, number], alpha: number) {
  for (let y = Math.max(0, y0); y < Math.min(h, y0 + rh); y++) for (let x = Math.max(0, x0); x < Math.min(w, x0 + rw); x++) {
    const p = (y * w + x) * 4;
    bmp[p] = bmp[p] * (1 - alpha) + rgb[0] * alpha;
    bmp[p + 1] = bmp[p + 1] * (1 - alpha) + rgb[1] * alpha;
    bmp[p + 2] = bmp[p + 2] * (1 - alpha) + rgb[2] * alpha;
    bmp[p + 3] = 255;
  }
}

const band0 = (unit: number) => 30 * unit;

export type Watermark = { copyright: string; licensed_to: string; student_id: string; notice: string };

/** Personalised watermark: subtle repeated identity lines plus a legible footer notice. */
export function applyWatermark(bmp: Uint8ClampedArray | Uint8Array, w: number, h: number, wm: Watermark) {
  const unit = Math.max(1, Math.round(w / 640));          // 1 at 640px, 2 at 1280px
  const ident = `LICENSED TO ${wm.licensed_to} | ${wm.student_id}`;
  const tw = textWidth(ident, unit) + 80 * unit;
  for (let row = 0, y = 40 * unit; y < h - 40 * unit - band0(unit); row++, y += 90 * unit) {
    for (let x = -((row * 137 * unit) % tw); x < w; x += tw) drawText(bmp, w, h, x, y, ident, unit, [128, 128, 128], 0.13);
  }
  // Footer (three short lines so long names never collide): copyright, licensee and id, notice.
  const band = 30 * unit;
  fillRect(bmp, w, h, 0, h - band, w, band, [8, 20, 38], 0.75);
  drawText(bmp, w, h, 8 * unit, h - band + 3 * unit, wm.copyright, unit, [255, 255, 255], 0.95);
  drawText(bmp, w, h, 8 * unit, h - band + 12 * unit, `LICENSED TO: ${wm.licensed_to} | STUDENT ID: ${wm.student_id}`, unit, [255, 255, 255], 0.95);
  drawText(bmp, w, h, 8 * unit, h - band + 21 * unit, wm.notice, unit, [255, 196, 0], 0.95);
}
