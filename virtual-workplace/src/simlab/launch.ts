import { LAB_URL } from './links';

/**
 * Opens the Simulation Lab in a new tab. No token or credential is ever put in the URL: in the
 * connected build both pages share the same Supabase sign-in (same site), and the Lab re-checks the
 * student, subscription, programmes and progress on the server when it loads.
 */
export function launchLab(path = '/') {
  const a = document.createElement('a');
  a.href = `${LAB_URL}#${path}`;
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
