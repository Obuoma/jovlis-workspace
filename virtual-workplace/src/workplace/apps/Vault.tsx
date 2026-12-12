/** JOVLIS Credential Vault: a fictional secret manager. No secret value exists anywhere: only references. */
import { useState } from 'react';
import { History, KeyRound, Plus, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useWorkplace } from '../context';
import { AppFrame, Empty, ErrorBar, Field, Input, Modal, Pill, RailItem, SaveState, Select, TextArea, Toolbar, cx } from '../kit';
import { DEFAULT_CREDENTIAL, newCredential, revoke, rotate, SCOPES, type Scope, type VaultCredential } from '../../safety/vault';
import type { Rec } from '../store';

export function VaultApp() {
  const ws = useWorkplace();
  const [tab, setTab] = useState<'credentials' | 'audit' | 'guide'>('credentials');
  const [adding, setAdding] = useState(false);
  const [revoking, setRevoking] = useState<Rec<VaultCredential> | null>(null);
  const creds = ws.list<VaultCredential>('credential').sort((a, b) => a.data.name.localeCompare(b.data.name));
  const audit = ws.activity.filter((a) => a.app === 'vault');
  const now = new Date().toISOString();
  const state = (c: VaultCredential) => c.status === 'revoked' ? ['Revoked', '#EF4444'] : c.expires_at <= now ? ['Expired', '#F59E0B'] : new Date(c.expires_at).getTime() - Date.now() < 14 * 86400000 ? ['Expires soon', '#F59E0B'] : ['Active', '#16A34A'];

  const doRotate = (r: Rec<VaultCredential>) => ws.save([ws.patch(r, rotate(r.data, new Date().toISOString()))],
    [{ app: 'vault', type: 'vault.rotated', record_id: r.id, summary: `Rotated ${r.data.ref} to version ${r.data.version + 1}`, payload: { ref: r.data.ref, version: r.data.version + 1 } }]);
  const addDefault = () => { const c = ws.draft<VaultCredential>('vault', 'credential', DEFAULT_CREDENTIAL(new Date().toISOString())); return ws.save([c], [{ app: 'vault', type: 'vault.created', record_id: c.id, summary: `Created ${c.data.ref}`, payload: { ref: c.data.ref, scopes: c.data.scopes } }]); };

  return (
    <AppFrame label="JOVLIS Credential Vault" accent="#081426" rail={
      <div className="p-3">
        <Button variant="primary" icon={Plus} className="w-full" onClick={() => setAdding(true)}>New credential</Button>
        <div className="mt-3 space-y-0.5">
          <RailItem icon={KeyRound} label="Credentials" active={tab === 'credentials'} count={creds.filter((c) => c.data.status === 'active').length} onClick={() => setTab('credentials')} />
          <RailItem icon={History} label="Audit log" active={tab === 'audit'} count={audit.length} onClick={() => setTab('audit')} />
          <RailItem icon={ShieldCheck} label="How references work" active={tab === 'guide'} onClick={() => setTab('guide')} />
        </div>
      </div>}>
      <Toolbar><span className="text-[13px] font-semibold">{tab === 'credentials' ? 'Credentials' : tab === 'audit' ? 'Audit log' : 'How references work'}</span><span className="ml-auto"><SaveState /></span></Toolbar>
      <ErrorBar />
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <p className="mb-3 rounded-md border border-line bg-surface-2 px-3 py-2 text-[12.5px] text-text-2">Fictional training vault. No secret value is stored or shown anywhere in the Lab: applications receive a reference such as <code>vault://lumenstack/crm-webhooks</code>, and the sandbox checks its status, scopes and expiry. Never paste a real key, password or token into any JOVLIS application.</p>
        {tab === 'credentials' && (creds.length === 0
          ? <Empty icon={KeyRound} title="No credentials yet" body="Create one, or add the sandbox credential your manager set up for the CRM webhooks." action={<Button onClick={() => void addDefault()}>Add the CRM webhooks credential</Button>} />
          : <table className="w-full text-[13px]">
              <thead><tr className="text-left text-[11.5px] uppercase tracking-wide text-text-2"><th className="py-1.5">Name and reference</th><th>Scopes</th><th>Version</th><th>Expires</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
              <tbody>{creds.map((r) => { const c = r.data; const [label, colour] = state(c); return (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="py-2"><div className="font-medium">{c.name}</div><code className="text-[12px] text-text-2">{c.ref}</code><div className="text-[11.5px] text-text-2">{c.service} · env var <code>{c.env_var}</code> · secret {c.hint}</div></td>
                  <td className="py-2">{c.scopes.map((s) => <Pill key={s} className="mr-1">{s}</Pill>)}</td>
                  <td className="py-2">v{c.version}{c.rotated_at ? <div className="text-[11.5px] text-text-2">rotated {c.rotated_at.slice(0, 10)}</div> : null}</td>
                  <td className="py-2">{c.expires_at.slice(0, 10)}</td>
                  <td className="py-2"><Pill colour={colour}>{label}</Pill>{c.revoked_reason ? <div className="text-[11.5px] text-text-2">{c.revoked_reason}</div> : null}</td>
                  <td className="py-2 text-right">{c.status === 'active' && <span className="inline-flex gap-1"><Button size="sm" icon={RefreshCw} onClick={() => void doRotate(r)}>Rotate</Button><Button size="sm" icon={ShieldOff} onClick={() => setRevoking(r)}>Revoke</Button></span>}</td>
                </tr>); })}</tbody>
            </table>)}
        {tab === 'audit' && (audit.length === 0 ? <Empty icon={History} title="No vault activity yet" /> :
          <ul className="space-y-1 text-[13px]">{audit.map((a) => <li key={a.id} className="flex gap-3 border-b border-line py-1.5"><span className="w-40 shrink-0 text-text-2">{new Date(a.at).toLocaleString()}</span><span className="w-32 shrink-0 font-mono text-[12px]">{a.type}</span><span>{a.summary}</span></li>)}</ul>)}
        {tab === 'guide' && <div className="max-w-2xl space-y-2 text-[13.5px]">
          <p><strong>Secret manager.</strong> The vault holds credentials; applications never see the value. You copy the <em>reference</em>, not the key.</p>
          <p><strong>Environment variables.</strong> In real systems the reference is configured as an environment variable (for example <code>CRM_WEBHOOKS_KEY=vault://lumenstack/crm-webhooks</code>) so code and workflows never contain secrets.</p>
          <p><strong>Scopes.</strong> Give each credential only the permissions it needs. A webhook credential cannot read contacts.</p>
          <p><strong>Expiry and rotation.</strong> Credentials expire. Rotating issues a new version; anything pinned to an old version (<code>@v1</code>) stops working, which is how you find forgotten integrations.</p>
          <p><strong>Revocation and incident response.</strong> If a key is exposed, revoke it at once, record why, rotate dependants, then check the audit log for use after exposure.</p>
        </div>}
      </div>
      {adding && <NewCredential onClose={() => setAdding(false)} />}
      {revoking && <RevokeCredential rec={revoking} onClose={() => setRevoking(null)} />}
    </AppFrame>
  );
}

function NewCredential({ onClose }: { onClose: () => void }) {
  const ws = useWorkplace();
  const [name, setName] = useState(''); const [service, setService] = useState('Lumenstack CRM sandbox');
  const [scopes, setScopes] = useState<Scope[]>(['crm.webhooks:write']); const [days, setDays] = useState('90');
  const exists = (ref: string) => ws.list<VaultCredential>('credential').some((r) => r.data.ref === ref);
  const draft = name.trim() ? newCredential({ name, service, scopes, days: Number(days), now: new Date().toISOString() }) : null;
  const save = async () => {
    if (!draft || exists(draft.ref) || !scopes.length) return;
    const c = ws.draft<VaultCredential>('vault', 'credential', draft);
    if (await ws.save([c], [{ app: 'vault', type: 'vault.created', record_id: c.id, summary: `Created ${draft.ref} (${scopes.join(', ')}), expires ${draft.expires_at.slice(0, 10)}`, payload: { ref: draft.ref, scopes } }])) onClose();
  };
  return (
    <Modal title="New credential" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!draft || !scopes.length || (draft && exists(draft.ref))} onClick={() => void save()}>Create</Button></>}>
      <div className="space-y-3">
        <Field label="Name" hint={draft ? `Reference: ${draft.ref}` : 'For example: Reporting API'} error={draft && exists(draft.ref) ? 'A credential with this reference already exists.' : null}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Service"><Input value={service} onChange={(e) => setService(e.target.value)} /></Field>
        <fieldset><legend className="mb-1 text-[12.5px] font-medium">Scopes (least privilege)</legend>{SCOPES.map((s) => (
          <label key={s.key} className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={scopes.includes(s.key)} onChange={(e) => setScopes((v) => e.target.checked ? [...v, s.key] : v.filter((x) => x !== s.key))} /><code className="text-[12px]">{s.key}</code><span className="text-text-2">{s.label}</span></label>))}</fieldset>
        <Field label="Expires after"><Select value={days} onChange={(e) => setDays(e.target.value)}>{['7', '30', '90', '180'].map((d) => <option key={d} value={d}>{d} days</option>)}</Select></Field>
        <p className={cx('text-[12px] text-text-2')}>No secret is entered here. The vault issues a fictional, masked credential; workflows and API calls use the reference.</p>
      </div>
    </Modal>
  );
}

function RevokeCredential({ rec, onClose }: { rec: Rec<VaultCredential>; onClose: () => void }) {
  const ws = useWorkplace();
  const [reason, setReason] = useState('');
  const save = async () => {
    if (!reason.trim()) return;
    if (await ws.save([ws.patch(rec, revoke(rec.data, new Date().toISOString(), reason.trim()))], [{ app: 'vault', type: 'vault.revoked', record_id: rec.id, summary: `Revoked ${rec.data.ref}: ${reason.trim()}`, payload: { ref: rec.data.ref } }])) onClose();
  };
  return (
    <Modal title={`Revoke ${rec.data.name}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!reason.trim()} onClick={() => void save()}>Revoke</Button></>}>
      <p className="mb-2 text-[13px]">Anything using <code>{rec.data.ref}</code> will fail authentication at once. Record why, for the incident log.</p>
      <Field label="Reason"><TextArea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: reference shared in a chat channel" /></Field>
    </Modal>
  );
}
