import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, RotateCcw, Send, UserPlus, Users, XCircle } from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import { STAGES, type Contact, type LabError, type PracticeMode, type Session, type Stage, type Submission } from '../../lab/api';
import { Badge, Button, Card, EmptyState } from '../../design-system/components/ui';
import { ErrorNotice, LockNotice } from './common';

const stageLabel = (s: Stage) => STAGES.find((x) => x.value === s)?.label ?? s;
const input = 'h-8 w-full rounded-md border border-line bg-surface px-2 text-[13px] text-text';

/** Practice CRM for exercise crm.contact_types.v1. Every write goes through the server, which re-checks access. */
export function CrmPractice({ exercise, go, initialMode = 'guided' }: { exercise: string; go: (to: string) => void; initialMode?: PracticeMode }) {
  const api = useLab();
  const [mode, setMode] = useState<PracticeMode>(initialMode);
  const [session, setSession] = useState<Session | null>(null);
  const [lock, setLock] = useState<LabError | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [error, setError] = useState<LabError | null>(null);
  const [result, setResult] = useState<Submission | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ first: '', last: '', email: '', stage: 'lead' as Stage });
  const [editing, setEditing] = useState<Contact | null>(null);

  const refresh = async (sid: string) => {
    const r = await api.listContacts(sid);
    if (r.ok) setContacts(r.contacts); else setError(r.error);
  };
  useEffect(() => { setSession(null); setResult(null); setLock(null); setContacts([]); }, [exercise]);

  const start = async () => {
    setBusy(true); setError(null); setResult(null);
    const r = await api.startPractice(exercise, mode);
    setBusy(false);
    if (!r.ok) { setLock(r.error); return; }
    setLock(null); setSession(r); await refresh(r.session_id);
  };
  const create = async (e: FormEvent) => {
    e.preventDefault(); if (!session) return;
    setBusy(true); setError(null);
    const r = await api.createContact(session.session_id, { ...form, requestId: crypto.randomUUID?.() });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setForm({ first: '', last: '', email: '', stage: 'lead' });
    await refresh(session.session_id);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); if (!editing || !session) return;
    setBusy(true); setError(null);
    const r = await api.updateContact(editing.id, editing.version, { stage: editing.lifecycle_stage, notes: editing.notes ?? '' });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setEditing(null); await refresh(session.session_id);
  };
  const submit = async () => {
    if (!session) return;
    setBusy(true); setError(null);
    const r = await api.submitPractice(session.session_id);
    setBusy(false);
    if (!r.ok) setError(r.error); else setResult(r);
  };
  const reset = async () => {
    if (!session) return;
    setBusy(true);
    const r = await api.resetPractice(session.session_id);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setSession(null); setContacts([]); setResult(null); setEditing(null);
  };

  if (!session) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Card title="Start a practice attempt">
          <fieldset className="space-y-2 text-[13px]">
            <legend className="mb-2 text-text-2">Choose how this attempt counts.</legend>
            {([['guided', 'Guided practice', 'Step-by-step. Passing records the competency (provisional until reviewed).'], ['free', 'Free practice', 'Explore freely. You get feedback, but grades and competencies never change.']] as const).map(([v, label, help]) => (
              <label key={v} className="flex cursor-pointer items-start gap-2 rounded-md border border-line p-2 has-[:checked]:border-accent">
                <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1" />
                <span><span className="font-medium">{label}</span><span className="block text-text-2">{help}</span></span>
              </label>
            ))}
          </fieldset>
          {lock && <div className="mt-3"><LockNotice decision={lock} go={go} /></div>}
          <div className="mt-4"><Button variant="primary" onClick={start} disabled={busy}>{busy ? 'Starting…' : 'Start practice'}</Button></div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Card title={session.title} action={<Badge tone={session.mode === 'free' ? 'neutral' : 'info'}>{session.mode === 'free' ? 'Free practice' : 'Guided practice'}</Badge>}>
        <p className="text-[13px]">{session.instructions.brief}</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-text-2">{session.instructions.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <p className="mt-2 text-[12px] text-text-2">{session.instructions.safety}</p>
      </Card>

      {error && <ErrorNotice error={error} />}

      {result && (
        <Card title="Feedback">
          <div className="mb-2 flex items-center gap-2 text-[14px] font-semibold">
            {result.passed ? <><CheckCircle2 size={18} className="text-success" aria-hidden /> All checks passed</> : <><XCircle size={18} className="text-danger-text" aria-hidden /> Not yet: review the checks below</>}
          </div>
          <ul className="space-y-1 text-[13px]">
            {result.checks.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                {c.passed ? <CheckCircle2 size={14} className="text-success" aria-label="Passed" /> : <XCircle size={14} className="text-danger-text" aria-label="Not passed" />}
                {c.label}
              </li>
            ))}
          </ul>
          {result.competency && (
            <p className="mt-3 text-[13px]">Competency {result.competency.newly_achieved ? 'recorded' : 'already held'}: <strong>{result.competency.name}</strong> {result.competency.provisional && <Badge tone="warning">Provisional</Badge>}</p>
          )}
          {result.note && <p className="mt-3 text-[12px] text-text-2">{result.note}</p>}
          <div className="mt-3"><Button icon={RotateCcw} onClick={reset}>Start again</Button></div>
        </Card>
      )}

      {!result && (
        <div className="grid gap-4 lg:grid-cols-5">
          <Card title="Contacts" className="lg:col-span-3" padded={false}>
            {contacts.length === 0 ? <EmptyState icon={Users} title="No contacts yet" body="Create your first contact with the form." /> : (
              <table className="w-full text-[13px]">
                <caption className="sr-only">Contacts in this practice attempt</caption>
                <thead className="text-left text-[12px] text-text-2"><tr><th className="px-4 py-2 font-medium">Name</th><th className="px-2 py-2 font-medium">Email</th><th className="px-2 py-2 font-medium">Stage</th><th className="px-2 py-2"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {contacts.map((c) => (
                    <tr key={c.id} className="border-t border-line">
                      <td className="px-4 py-2">{c.first_name} {c.last_name}</td>
                      <td className="px-2 py-2 font-mono text-[12px]">{c.email}</td>
                      <td className="px-2 py-2"><Badge>{stageLabel(c.lifecycle_stage)}</Badge></td>
                      <td className="px-2 py-2 text-right"><Button size="sm" variant="ghost" onClick={() => setEditing({ ...c })} aria-label={`Edit ${c.first_name} ${c.last_name}`}>Edit</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <div className="space-y-4 lg:col-span-2">
            {editing ? (
              <Card title={`Edit ${editing.first_name} ${editing.last_name}`}>
                <form onSubmit={save} className="space-y-2 text-[13px]">
                  <label className="block">Lifecycle stage
                    <select className={input} value={editing.lifecycle_stage} onChange={(e) => setEditing({ ...editing, lifecycle_stage: e.target.value as Stage })}>
                      {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </label>
                  <label className="block">Notes
                    <textarea className={input + ' h-20 py-1'} maxLength={2000} value={editing.notes ?? ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
                  </label>
                  <div className="flex gap-2"><Button variant="primary" type="submit" disabled={busy}>Save changes</Button><Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div>
                </form>
              </Card>
            ) : (
              <Card title="New contact">
                <form onSubmit={create} className="space-y-2 text-[13px]">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">First name<input className={input} value={form.first} onChange={(e) => setForm({ ...form, first: e.target.value })} autoComplete="off" /></label>
                    <label className="block">Last name<input className={input} value={form.last} onChange={(e) => setForm({ ...form, last: e.target.value })} autoComplete="off" /></label>
                  </div>
                  <label className="block">Email<input className={input} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@company.example" autoComplete="off" aria-describedby="email-help" /></label>
                  <p id="email-help" className="text-[12px] text-text-2">Use a fictional address ending in .example. Nothing is ever sent.</p>
                  <label className="block">Lifecycle stage
                    <select className={input} value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value as Stage })}>
                      {STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                  </label>
                  <Button variant="primary" type="submit" icon={UserPlus} disabled={busy}>Create contact</Button>
                </form>
              </Card>
            )}
            <Card>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" icon={Send} onClick={submit} disabled={busy}>Submit for feedback</Button>
                <Button icon={RotateCcw} onClick={reset} disabled={busy}>Reset attempt</Button>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
