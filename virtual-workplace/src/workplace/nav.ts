/** Cross-application navigation: open another app, optionally focused on one record. */
import { useEffect, useState } from 'react';

type Opener = (app: string, focus?: string | null) => void;
let opener: Opener = () => {};
const focus = new Map<string, string>();
const listeners = new Set<() => void>();

export function setOpener(fn: Opener) { opener = fn; }
export function openApp(app: string, focusId?: string | null) {
  if (focusId) focus.set(app, focusId);
  listeners.forEach((l) => l());
  opener(app, focusId);
}
/** Returns the record another app asked this app to show, once; then clears it. */
export function useFocus(app: string): string | null {
  const [, set] = useState(0);
  useEffect(() => { const l = () => set((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  const f = focus.get(app) ?? null;
  useEffect(() => { if (f) focus.delete(app); }, [app, f]);
  return f;
}
