/**
 * Points at a real control inside an application: a ring around it and a short caption, used by the
 * Watch and Build demonstration ("the instructor clicks here, because…") and by "Show me where".
 * Plain DOM so it can sit above any application without changing its layout.
 */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Visible buttons in the application area (never the side panel), matched by their text. */
export function findButton(text: string, o: { startsWith?: boolean; last?: boolean } = {}): HTMLElement | null {
  const root = document.querySelector('main') ?? document.body;
  const hits = [...root.querySelectorAll<HTMLElement>('button')].filter((b) => {
    if ((b as HTMLButtonElement).disabled || b.closest('[data-learn-panel]') || !b.offsetParent) return false;
    const t = (b.innerText || b.textContent || '').trim();
    return o.startsWith ? t.startsWith(text) : t === text;
  });
  return (o.last ? hits[hits.length - 1] : hits[0]) ?? null;
}

let current: HTMLElement[] = [];
export function clearHighlight() { current.forEach((n) => n.remove()); current = []; }

export function highlight(el: HTMLElement, caption?: string) {
  clearHighlight();
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  const ring = document.createElement('div');
  ring.setAttribute('data-learn-highlight', '');
  ring.setAttribute('aria-hidden', 'true');
  Object.assign(ring.style, { position: 'fixed', left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px`, borderRadius: '10px', border: '2px solid var(--gold, #FFC400)', boxShadow: '0 0 0 4px color-mix(in srgb, var(--gold, #FFC400) 30%, transparent)', zIndex: '9998', pointerEvents: 'none', transition: 'all .2s' });
  current.push(ring); document.body.appendChild(ring);
  if (caption) {
    const tip = document.createElement('div');
    tip.setAttribute('role', 'status');
    tip.textContent = caption;
    const below = r.bottom + 70 < window.innerHeight;
    Object.assign(tip.style, { position: 'fixed', left: `${Math.max(8, Math.min(r.left, window.innerWidth - 328))}px`, top: below ? `${r.bottom + 10}px` : `${Math.max(8, r.top - 64)}px`, maxWidth: '320px', padding: '8px 10px', borderRadius: '8px', background: 'var(--surface, #fff)', color: 'var(--text, #111)', border: '1px solid var(--line, #ddd)', boxShadow: '0 6px 24px rgba(0,0,0,.18)', font: '500 12.5px/1.4 Inter, system-ui, sans-serif', zIndex: '9999', pointerEvents: 'none' });
    current.push(tip); document.body.appendChild(tip);
  }
}

/** Highlight, pause so the student can see it, then click. Returns false when the control is not on screen. */
export async function pointAndClick(find: () => HTMLElement | null, caption: string, pause = 1100): Promise<boolean> {
  for (let i = 0; i < 20 && !find(); i++) await sleep(100);
  const el = find(); if (!el) return false;
  highlight(el, caption); await sleep(pause);
  const again = find() ?? el; again.click(); await sleep(450);
  clearHighlight();
  return true;
}
