import { useEffect, useState } from 'react';

/** Tiny hash router: the shell stays mounted, so switching pages never reloads or drops state. */
export function useHashRoute(): [string, (to: string) => void] {
  const read = () => (window.location.hash.replace(/^#/, '') || '/dashboard');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [route, (to: string) => { window.location.hash = to; }];
}
