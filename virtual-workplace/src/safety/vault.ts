/**
 * Fictional credential vault (Phase 1). Replaces the plain-text sandbox key the workflow builder used.
 * Students learn secret managers, environment variables, references, scopes, expiry, rotation,
 * revocation, audit logs and incident response, without ever handling a secret:
 * - a credential record holds a reference (vault://...), scopes, status, version, expiry and a masked
 *   hint; there is no secret value anywhere (the sandbox validates the reference, not a key);
 * - workflow steps and API calls carry the reference; raw keys are refused (and blocked by the guard);
 * - every action is in the vault's audit log (the shared activity log, app 'vault').
 */
export type Scope = 'crm.webhooks:write' | 'crm.contacts:read' | 'crm.contacts:write' | 'mail.send:sandbox' | 'reports:read';
export const SCOPES: { key: Scope; label: string }[] = [
  { key: 'crm.webhooks:write', label: 'Call CRM webhooks' }, { key: 'crm.contacts:read', label: 'Read CRM contacts' },
  { key: 'crm.contacts:write', label: 'Create and update CRM contacts' }, { key: 'mail.send:sandbox', label: 'Send sandbox mail' }, { key: 'reports:read', label: 'Read reports' },
];

export interface VaultCredential {
  name: string; ref: string; service: string; env_var: string; scopes: Scope[];
  status: 'active' | 'revoked'; version: number; hint: string;
  created_at: string; expires_at: string; rotated_at: string | null; revoked_at: string | null; revoked_reason?: string | null;
  fictional: true;
}

const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
export const maskHint = () => `••••${hex(4)}`;
export const slugRef = (company: string, name: string) => `vault://${company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
const addDays = (iso: string, d: number) => new Date(new Date(iso).getTime() + d * 86400000).toISOString();

export function newCredential(o: { name: string; service: string; scopes: Scope[]; days: number; company?: string; now: string }): VaultCredential {
  const ref = slugRef(o.company ?? 'lumenstack', o.name);
  return { name: o.name.trim(), ref, service: o.service.trim(), env_var: ref.split('/').pop()!.toUpperCase().replace(/-/g, '_') + '_KEY', scopes: o.scopes, status: 'active', version: 1, hint: maskHint(),
    created_at: o.now, expires_at: addDays(o.now, o.days), rotated_at: null, revoked_at: null, fictional: true };
}
export const DEFAULT_CREDENTIAL = (now: string): VaultCredential => newCredential({ name: 'CRM webhooks', service: 'Lumenstack CRM sandbox', scopes: ['crm.webhooks:write'], days: 90, now });
export const rotate = (c: VaultCredential, now: string): VaultCredential => ({ ...c, version: c.version + 1, hint: maskHint(), rotated_at: now });
export const revoke = (c: VaultCredential, now: string, reason: string): VaultCredential => ({ ...c, status: 'revoked', revoked_at: now, revoked_reason: reason });

export const isReference = (v: string | undefined) => !!v && /^vault:\/\/[a-z0-9-]+\/[a-z0-9-]+(@v\d+)?$/.test(v.trim());

/** How the sandbox authenticates a call that names a credential reference. */
export function resolveCredential(creds: VaultCredential[], value: string | undefined, scope: Scope, now: string): { ok: boolean; status: number; message: string } {
  if (!value) return { ok: false, status: 401, message: 'Missing credential. Choose a reference from the Credential Vault.' };
  if (!isReference(value)) return { ok: false, status: 400, message: 'Raw secrets are not accepted. Store the key in the Credential Vault and use its reference (vault://...).' };
  const [ref, pin] = value.trim().split('@v');
  const c = creds.find((x) => x.ref === ref);
  if (!c) return { ok: false, status: 401, message: `Unknown credential reference ${ref}.` };
  if (c.status === 'revoked') return { ok: false, status: 401, message: `Credential ${ref} was revoked${c.revoked_reason ? ` (${c.revoked_reason})` : ''}.` };
  if (c.expires_at <= now) return { ok: false, status: 401, message: `Credential ${ref} expired on ${c.expires_at.slice(0, 10)}. Rotate it or set a new expiry.` };
  if (pin && Number(pin) !== c.version) return { ok: false, status: 401, message: `Version ${pin} of ${ref} was rotated out; the current version is ${c.version}.` };
  if (!c.scopes.includes(scope)) return { ok: false, status: 403, message: `Credential ${ref} does not have the scope ${scope}.` };
  return { ok: true, status: 200, message: 'OK' };
}
