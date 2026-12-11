/**
 * Where the Student Portal and the Simulation Lab live. Set at build time (VITE_PORTAL_URL,
 * VITE_LAB_URL) so a staging build can point at its staging hosts. lab.jovlis.org is a proposal
 * only: no DNS has been changed.
 */
export const PORTAL_URL: string = import.meta.env.VITE_PORTAL_URL || './index.html#/dashboard';
export const LAB_URL: string = import.meta.env.VITE_LAB_URL || './lab.html';
