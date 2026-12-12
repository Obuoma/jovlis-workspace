/**
 * Phase 1 pages: the four environment pages, the administrator safety review queue and approved
 * dataset registry, and the student's own safety notices. Every decision is made by the backend
 * (server RPCs, or the offline mock); these pages only display and send review decisions.
 */
import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Database, FlaskConical, FolderKanban, GraduationCap, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Button, Card } from '../design-system/components/ui';
import { useWorkplace } from '../workplace/context';
import { Field, Modal, Pill, Select, TextArea, cx } from '../workplace/kit';
import type { DatasetEntry, EnvAccess, EnvKey, SafetyEvent } from '../workplace/store';
import { ENVIRONMENTS, envByKey } from './environments';
import { ScenarioCentre } from '../sim/ui/Scenarios';

export const ENV_ICONS: Record<EnvKey, typeof GraduationCap> = { learning: GraduationCap, simulation: FlaskConical, project: FolderKanban, assessment: ClipboardCheck };
const ASSIST: [keyof (typeof ENVIRONMENTS)[number]['assistance'], string][] = [['assistant', 'AI assistant'], ['hints', 'Hints'], ['playbook', 'Playbook'], ['academy', 'Academy lessons'], ['step_checklist', 'Step checklist']];
const assistValue = (v: boolean | string) => (v === true ? 'Yes' : v === false ? 'No' : String(v).replace(/_/g, ' '));
const KIND: Record<string, string> = { email: 'email address', phone: 'phone number', social: 'social or messaging contact', credential: 'credential or key' };
const STATUS: Record<SafetyEvent['status'], string> = { open: 'Awaiting review', false_positive: 'False positive', confirmed: 'Confirmed', dismissed: 'Dismissed' };
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function useEnvAccess() {
  const ws = useWorkplace();
  const [acc, setAcc] = useState<EnvAccess | null>(null);
  useEffect(() => { let live = true; void ws.backend.envAccess().then((r) => { if (live && r.ok) setAcc(r); }); return () => { live = false; }; }, [ws.backend]);
  return acc;
}

/** One environment: its rules, whether this student may enter (server answer), and its scenarios. */
export function EnvPage({ env, isAdmin }: { env: EnvKey; isAdmin: boolean }) {
  const e = envByKey(env)!;
  const acc = useEnvAccess();
  const server = acc?.environments.find((x) => x.key === env);
  const Icon = ENV_ICONS[env];
  const open = e.status === 'active' && (server?.allowed ?? true);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--brand)_14%,transparent)] text-brand"><Icon size={22} aria-hidden /></span>
        <div>
          <h2 className="font-display text-[26px] font-semibold tracking-tight">{e.name}</h2>
          <p className="mt-1 max-w-3xl text-[14px] text-text-2">{e.description}</p>
        </div>
      </header>
      <Card>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          {ASSIST.map(([k, l]) => <span key={k}><span className="text-text-2">{l}:</span> <strong>{assistValue(e.assistance[k])}</strong></span>)}
          <span><span className="text-text-2">Data:</span> <strong>approved fictional datasets only</strong></span>
        </div>
      </Card>
      {e.status === 'planned' ? (
        <Card><div className="flex items-start gap-3"><Lock size={18} aria-hidden className="mt-0.5 text-text-2" />
          <div className="text-[14px]"><p className="font-semibold">Planned: not open yet</p>
            <p className="mt-1 text-text-2">Team projects, the AI project manager, invitations, roles and project assessment come in a later phase. Nothing here is simulated yet, and joining a project will never change your subscription.{isAdmin ? ' Administrators can see this page; the server refuses project workspaces for students.' : ''}</p></div></div></Card>
      ) : !open ? (
        <Card><div className="flex items-start gap-3"><Lock size={18} aria-hidden className="mt-0.5 text-text-2" /><p className="text-[14px] text-text-2">This environment is not included in your current access ({server?.reason ?? 'not available'}).</p></div></Card>
      ) : (
        <ScenarioCentre isAdmin={false} env={env} />
      )}
    </div>
  );
}

/** Administrator queue of blocked entries. Only a redacted preview is stored; the original was never saved. */
export function SafetyQueue() {
  const ws = useWorkplace();
  const [status, setStatus] = useState<string>('open');
  const [rows, setRows] = useState<SafetyEvent[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const [pick, setPick] = useState<SafetyEvent | null>(null);
  const load = useCallback(async () => {
    const r = await ws.backend.adminSafetyQueue(status || null);
    if (r.ok) { setRows(r.events); setCounts(r.counts); setErr(null); } else { setRows([]); setErr(r.error.message); }
  }, [ws.backend, status]);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <header>
        <h2 className="font-display text-[26px] font-semibold tracking-tight">Safety review</h2>
        <p className="mt-1 max-w-3xl text-[14px] text-text-2">Entries the Lab refused because they looked like personal contact details or credentials. The original text was not saved: you see a redacted preview and the context only. A flag is not proof of misconduct; mark false positives so the rules can be improved.</p>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        {(['open', 'false_positive', 'confirmed', 'dismissed', ''] as const).map((s) => (
          <Button key={s || 'all'} size="sm" variant={status === s ? 'primary' : 'ghost'} onClick={() => setStatus(s)}>{s ? STATUS[s] : 'All'}{s && counts[s] ? ` (${counts[s]})` : ''}</Button>
        ))}
      </div>
      {err && <p role="alert" className="text-danger-text">{err}</p>}
      {!rows ? <p className="text-text-2" aria-busy="true">Loading…</p> : rows.length === 0 ? <Card><p className="text-[14px] text-text-2">No entries in this view.</p></Card> : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[820px] border-collapse text-[13px]">
            <thead className="bg-surface-2 text-left"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Student</th><th className="px-3 py-2">Where</th><th className="px-3 py-2">Detected</th><th className="px-3 py-2">Redacted preview</th><th className="px-3 py-2">Status</th><th className="px-3 py-2" /></tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.id} className="border-t border-line align-top">
                <td className="whitespace-nowrap px-3 py-2">{when(e.created_at)}</td>
                <td className="px-3 py-2">{e.email ?? 'This browser'}{(e.previous_events ?? 0) > 0 && <div className="text-[12px] text-text-2">{e.previous_events} earlier</div>}</td>
                <td className="px-3 py-2">{e.channel.replace(/_/g, ' ')}{e.app ? ` · ${e.app}` : ''}<div className="text-[12px] text-text-2">{e.environment ?? ''}{e.workspace ? ` · ${e.workspace}` : ''}</div></td>
                <td className="px-3 py-2">{e.kinds.map((k) => KIND[k] ?? k).join(', ')}</td>
                <td className="max-w-[320px] px-3 py-2"><code className="break-words text-[12px]">{e.redacted_preview}</code></td>
                <td className="px-3 py-2"><Pill className="border-line">{STATUS[e.status]}</Pill>{e.review_note && <div className="mt-1 text-[12px] text-text-2">{e.review_note}</div>}</td>
                <td className="px-3 py-2"><Button size="sm" onClick={() => setPick(e)}>Review</Button></td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      {pick && <ReviewModal e={pick} onClose={() => setPick(null)} onDone={() => { setPick(null); void load(); }} />}
    </div>
  );
}

function ReviewModal({ e, onClose, onDone }: { e: SafetyEvent; onClose: () => void; onDone: () => void }) {
  const ws = useWorkplace();
  const [decision, setDecision] = useState<'false_positive' | 'confirmed' | 'dismissed' | 'open'>(e.status === 'open' ? 'false_positive' : e.status);
  const [note, setNote] = useState(e.review_note ?? '');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => { const r = await ws.backend.adminSafetyReview(e.id, decision, note.trim() || undefined); if (r.ok) onDone(); else setErr(r.error.message); };
  return (
    <Modal title="Review blocked entry" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save review</Button></>}>
      <div className="space-y-3 text-[13.5px]">
        <p><strong>Detected:</strong> {e.kinds.map((k) => KIND[k] ?? k).join(', ')}{e.rules?.length ? <span className="text-text-2"> (rules: {e.rules.join(', ')})</span> : null}</p>
        <p><strong>Redacted preview:</strong> <code className="break-words">{e.redacted_preview}</code></p>
        {e.context && Object.keys(e.context).length > 0 && <p className="text-text-2">Context: {Object.entries(e.context).map(([k, v]) => `${k} ${String(v)}`).join(' · ')}</p>}
        <Field label="Decision"><Select value={decision} onChange={(x) => setDecision(x.target.value as typeof decision)}>
          <option value="false_positive">False positive (the rule was wrong)</option>
          <option value="dismissed">Dismiss (no action needed)</option>
          <option value="confirmed">Confirmed (follow up with the student)</option>
          <option value="open">Leave open</option>
        </Select></Field>
        <Field label="Note (optional)" hint="Do not paste the original contact details here."><TextArea rows={3} value={note} onChange={(x) => setNote(x.target.value)} /></Field>
        {err && <p role="alert" className="text-danger-text">{err}</p>}
      </div>
    </Modal>
  );
}

/** The central registry of approved fictional datasets, with usage counts. */
export function DatasetRegistry() {
  const ws = useWorkplace();
  const [rows, setRows] = useState<DatasetEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let live = true; void ws.backend.adminDatasets().then((r) => { if (!live) return; if (r.ok) setRows(r.datasets); else { setRows([]); setErr(r.error.message); } }); return () => { live = false; }; }, [ws.backend]);
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <header>
        <h2 className="font-display text-[26px] font-semibold tracking-tight">Approved datasets</h2>
        <p className="mt-1 max-w-3xl text-[14px] text-text-2">Every dataset a student may work with. Each scenario workspace receives its own instance from the server, generated from the approved version and the workspace seed; imports are compared with it.</p>
      </header>
      {err && <p role="alert" className="text-danger-text">{err}</p>}
      {!rows ? <p className="text-text-2" aria-busy="true">Loading…</p> : rows.map((d) => (
        <Card key={d.key}>
          <div className="flex flex-wrap items-start gap-3">
            <Database size={18} aria-hidden className="mt-0.5 text-text-2" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><h3 className="text-[15px] font-semibold">{d.title}</h3><Pill className="border-line">{d.status}</Pill><span className="text-[12px] text-text-2">{d.key} · v{d.version}</span></div>
              <p className="mt-1 text-[13px] text-text-2">{d.company} · {d.programmes.join(', ')} from Level {d.min_level} · approved by {d.approved_by}</p>
              <p className="mt-1 text-[13px]">{d.description}</p>
              <p className="mt-1 text-[12.5px] text-text-2">Permitted: {d.permitted_transformations.join(', ').replace(/_/g, ' ')}</p>
              {d.versions?.length ? <p className="mt-1 text-[12.5px] text-text-2">Versions: {d.versions.map((v) => `v${v.version} (${v.generator}${v.records ? `, ${v.records} records` : ''})`).join('; ')}</p> : null}
            </div>
            <div className="grid grid-cols-3 gap-4 text-center text-[12px]">
              {[['Issued', d.instances], ['Imports', d.imports], ['Not approved', d.unapproved_imports]].map(([l, v]) => (
                <div key={String(l)}><div className={cx('font-display text-[22px] font-semibold tabular-nums', l === 'Not approved' && Number(v) > 0 ? 'text-danger-text' : '')}>{v}</div><div className="text-text-2">{l}</div></div>
              ))}
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

/** A student's own safety notices: what was refused and its review status (never the original text). */
export function MySafetyEvents() {
  const ws = useWorkplace();
  const [rows, setRows] = useState<SafetyEvent[] | null>(null);
  useEffect(() => { let live = true; void ws.backend.mySafetyEvents().then((r) => { if (live) setRows(r.ok ? r.events : []); }); return () => { live = false; }; }, [ws.backend]);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <header>
        <h2 className="font-display text-[26px] font-semibold tracking-tight">Data safety</h2>
        <p className="mt-1 max-w-2xl text-[14px] text-text-2">In the Lab you work only with the approved fictional business data. Entries that look like personal contact details or real credentials are not saved, and an administrator reviews them. A review is not an accusation: many are simple false positives.</p>
      </header>
      {!rows ? <p className="text-text-2" aria-busy="true">Loading…</p> : rows.length === 0
        ? <Card><div className="flex items-center gap-3"><ShieldCheck size={18} aria-hidden className="text-success-text" /><p className="text-[14px]">Nothing has been blocked.</p></div></Card>
        : <ul className="space-y-2">{rows.map((e) => (
          <li key={e.id}><Card><div className="flex flex-wrap items-start gap-3"><ShieldAlert size={18} aria-hidden className="mt-0.5 text-text-2" />
            <div className="min-w-0 flex-1 text-[13.5px]"><div className="font-semibold">{e.kinds.map((k) => KIND[k] ?? k).join(', ')} in {e.channel.replace(/_/g, ' ')}{e.app ? ` (${e.app})` : ''}</div>
              <div className="text-text-2">{when(e.created_at)} · <code>{e.redacted_preview}</code></div></div>
            <Pill className="border-line">{STATUS[e.status]}</Pill></div></Card></li>))}</ul>}
    </div>
  );
}
