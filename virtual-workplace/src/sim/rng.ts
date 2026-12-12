/**
 * Seeded randomness. Every random choice in the simulation comes from a generator seeded by
 * (scenario seed, purpose, subject), so the same seed reproduces the same dataset, the same customer
 * behaviour and the same campaign outcomes for assessment, debugging and instructor review.
 */
export function hash32(s: string): number {
  // FNV-1a, then a final avalanche so similar strings give unrelated seeds
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

export interface Rng {
  /** uniform in [0, 1) */
  next(): number;
  int(min: number, max: number): number;
  pick<T>(xs: readonly T[]): T;
  chance(p: number): boolean;
  shuffle<T>(xs: readonly T[]): T[];
  /** pick by weight; weights need not sum to 1 */
  weighted<T extends string>(w: Partial<Record<T, number>>): T;
}

export function rng(...parts: (string | number)[]): Rng {
  let a = hash32(parts.join('|')) || 1;
  const next = () => {
    // mulberry32
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r: Rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (xs) => xs[Math.floor(next() * xs.length)],
    chance: (p) => next() < p,
    shuffle: (xs) => { const out = [...xs]; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; },
    weighted: (w) => {
      const entries = Object.entries(w).filter(([, v]) => (v as number) > 0) as [string, number][];
      const total = entries.reduce((s, [, v]) => s + v, 0);
      let x = next() * total;
      for (const [k, v] of entries) { x -= v; if (x < 0) return k as never; }
      return entries[entries.length - 1][0] as never;
    },
  };
  return r;
}

/** Short human-friendly seed, e.g. "K7Q2-M9TX". */
export function newSeed(src: () => number = Math.random): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) { if (i === 4) s += '-'; s += A[Math.floor(src() * A.length)]; }
  return s;
}
