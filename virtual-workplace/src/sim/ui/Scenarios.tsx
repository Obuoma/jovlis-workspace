/**
 * Simulation controls: the workspace switcher and shared virtual clock (SimBar), and the Scenario
 * centre where a student starts a seeded scenario, follows its steps, reads coaching, sees the
 * assessment, keeps snapshots and continues to the next task. Administrators also get a minimal
 * scenario builder preview.
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Archive, Camera, CheckCircle2, Circle, Clock, FastForward, GitBranch, History, Lightbulb, Lock, Play, RotateCcw, ShieldAlert, Sparkles, Target } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useSim, useWorkplace } from '../../workplace/context';
import { Field, Input, Modal, Pill, Select, TextArea, cx } from '../../workplace/kit';
import { openApp } from '../../workplace/nav';
import { SupabaseBackend, type SnapshotInfo, type WorkspaceInfo, type AssessmentRow, type EnvAccess, type EnvKey, type DatasetInstance } from '../../workplace/store';
import { envByKey, envOfMode } from '../../safety/environments';
import { CHECKS, CATEGORY, RECOVERY, SCENARIOS, evaluateSteps, type ScenarioTemplate } from '../scenarios';
import { generateDataset } from '../world';
import type { Mode, SimEvent } from '../types';
import { LEVEL_NAMES } from '../../lab/curriculum';

const H = 3600000;
const MODES: { key: Mode; label: string; help: string }[] = [
  { key: 'guided', label: 'Guided', help: 'Hints for every step and coaching as you go.' },
  { key: 'free', label: 'Free practice', help: 'No hints; coaching still appears.' },
  { key: 'workplace', label: 'Workplace simulation', help: 'Realistic pace: no hints, events arrive on business time.' },
  { key: 'assessment', label: 'Assessment', help: 'No hints or coaching until you submit. Submitting locks the workspace.' },
];
const wsLabel = (w: WorkspaceInfo) => (w.id ? `${w.title}${w.locked ? ' (submitted)' : ''}` : 'Programme workspace');
export const fmtSim = (iso: string, tz = 'Africa/Lagos') => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

function useWorkspaces() {
  const ws = useWorkplace();
  const [list, setList] = useState<WorkspaceInfo[]>([]);
  const key = `${ws.workspace.id}|${ws.workspace.locked}|${ws.status}`;
  const reload = () => { void ws.backend.workspaces().then((r) => { if (r.ok) setList(r.workspaces); }); };
  useEffect(reload, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { list, reload };
}

/** Workspace switcher and the shared simulated clock, above every application. */
export function SimBar() {
  const engine = useSim(); const ws = engine.ws;
  const { list } = useWorkspaces();
  const [busy, setBusy] = useState(false);
  if (ws.status !== 'ready') return null;
  const active = engine.active();
  if (!active && !ws.workspace.id && list.filter((w) => w.id).length === 0) return null;
  const pending = ws.list<SimEvent>('sim_event').filter((e) => e.data.status === 'pending' && e.data.type !== 'reputation_tick');
  const advance = async (ms: number, label: string) => { setBusy(true); await engine.advance(ms, label); setBusy(false); };
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-surface-2 px-3 py-1.5 text-[12.5px]" role="region" aria-label="Simulation controls">
      <label className="inline-flex items-center gap-1.5"><span className="font-semibold text-text-2">Workspace</span>
        <select aria-label="Workspace" className="h-7 max-w-[260px] rounded border border-line bg-surface px-1.5 text-[12.5px]" value={ws.workspace.id ?? ''} onChange={(e) => void ws.switchWorkspace(e.target.value || null)}>
          {(list.length ? list : [ws.workspace]).map((w) => <option key={w.id ?? 'p'} value={w.id ?? ''}>{wsLabel(w)}</option>)}
        </select>
      </label>
      {ws.workspace.locked && <Pill className="border-line"><Lock size={11} aria-hidden />Read-only (submitted)</Pill>}
      {active && engine.currentRun() && <Pill className="border-line" aria-label="Current mode"><span className="font-semibold">Mode:</span>&nbsp;{ws.workspace.type === 'demo' ? 'Demonstration (not graded)' : MODES.find((m) => m.key === engine.currentRun()!.data.mode)?.label}</Pill>}
      {active && <>
        <span className="inline-flex items-center gap-1.5" aria-live="polite"><Clock size={14} aria-hidden className="text-text-2" /><span className="font-semibold">Simulated time</span> {fmtSim(engine.now())} <span className="text-text-2">(Lagos)</span></span>
        {!ws.workspace.locked && <span className="inline-flex gap-1">
          <Button size="sm" variant="ghost" icon={FastForward} disabled={busy} onClick={() => void advance(H, '+1 hour')}>+1 hour</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void advance(engine.businessDaysMs(1), '+1 business day')}>+1 business day</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void advance(7 * 24 * H, '+1 week')}>+1 week</Button>
        </span>}
        {pending.length > 0 && <span className="text-text-2">{pending.length} event{pending.length === 1 ? '' : 's'} scheduled</span>}
      </>}
    </div>
  );
}

// ------------------------------------------------------------------ scenario centre
export function ScenarioCentre({ isAdmin = false, env }: { isAdmin?: boolean; env?: EnvKey }) {
  const engine = useSim(); const ws = engine.ws;
  const run = engine.currentRun();
  const [tab, setTab] = useState<'steps' | 'coaching' | 'assessment' | 'snapshots' | 'builder'>('steps');
  if (ws.status === 'loading') return <p className="text-text-2" aria-busy="true">Loading…</p>;
  const t = run ? engine.template(run.data.scenario_key) : undefined;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header>
        <div className="text-[12px] font-semibold uppercase tracking-[0.12em] text-text-2">{env ? envByKey(env)?.name : 'Simulation engine'}</div>
        <h2 className="font-display text-[26px] font-semibold">Scenarios</h2>
        <p className="max-w-3xl text-[14px] text-text-2">Each scenario opens in its own workspace with a fictional company, a seeded lead list and contacts who behave differently. Everything you do is saved, and nothing ever leaves the Lab: all email, domains and people are simulated.</p>
      </header>
      {run && t ? (
        <>
          <RunHeader />
          <nav className="flex flex-wrap gap-1 border-b border-line" aria-label="Scenario sections">
            {(['steps', 'coaching', 'assessment', 'snapshots', ...(isAdmin ? ['builder'] as const : [])] as const).map((k) => (
              <button key={k} onClick={() => setTab(k)} aria-current={tab === k ? 'page' : undefined} className={cx('-mb-px border-b-2 px-3 py-2 text-[13.5px] capitalize', tab === k ? 'border-brand font-semibold' : 'border-transparent text-text-2 hover:text-text')}>{k === 'builder' ? 'Scenario builder' : k}</button>
            ))}
          </nav>
          {tab === 'steps' && <Steps />}
          {tab === 'coaching' && <CoachingFeed />}
          {tab === 'assessment' && <Assessment />}
          {tab === 'snapshots' && <Snapshots />}
          {tab === 'builder' && <Builder />}
        </>
      ) : null}
      <Library env={env} isAdmin={isAdmin} />
      {isAdmin && !run && !env && <Builder />}
    </div>
  );
}

function RunHeader() {
  const engine = useSim(); const run = engine.currentRun()!; const t = engine.template(run.data.scenario_key)!;
  const steps = engine.steps(run); const done = steps.filter((s) => s.passed).length;
  const mode = MODES.find((m) => m.key === run.data.mode)!;
  const sealed = run.data.mode === 'assessment' && !run.data.submitted;
  return (
    <section className="rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid size-10 place-items-center rounded-lg bg-[color-mix(in_srgb,var(--brand)_14%,transparent)] text-brand"><Target size={20} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] font-semibold">{t.title}</h3>
          <p className="text-[13px] text-text-2">{t.programme} · Level {t.level} · {t.module} · {mode.label} mode · seed <code className="rounded bg-surface-2 px-1">{run.data.seed}</code> · started {fmtSim(run.data.started_at)}</p>
        </div>
        {sealed
          ? <div className="text-right"><div className="font-display text-[24px] font-semibold leading-none">{steps.length}</div><div className="text-[12px] text-text-2">tasks to complete</div></div>
          : <div className="text-right"><div className="font-display text-[24px] font-semibold leading-none">{done}/{steps.length}</div><div className="text-[12px] text-text-2">steps complete</div></div>}
      </div>
      {sealed
        ? <p className="mt-3 text-[12.5px] text-text-2">Assessment mode: your work is checked when you submit, so no step is marked done or not done until then.</p>
        : <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label="Scenario progress"><div className="h-full bg-brand" style={{ width: `${(done / Math.max(1, steps.length)) * 100}%` }} /></div>}
      <DatasetLine />
      {run.data.recovery && <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] p-3 text-[13px]"><ShieldAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-danger-text" /><span><strong>Recovery exercise assigned.</strong> {run.data.recovery.reason} Work through the recovery steps below: pause, diagnose, fix, and recover gradually.</span></p>}
    </section>
  );
}

function StepList({ steps, hints, details, sealed = false }: { steps: ReturnType<typeof evaluateSteps>; hints: boolean; details: boolean; sealed?: boolean }) {
  return (
    <ol className="divide-y divide-line rounded-xl border border-line bg-surface">
      {steps.map((s, i) => (
        <li key={s.key} className="flex items-start gap-3 px-4 py-3">
          {sealed ? <Circle size={18} aria-label="Checked when you submit" className="mt-0.5 shrink-0 text-text-3" />
            : s.passed ? <CheckCircle2 size={18} aria-label={s.na ? 'Not needed in this run' : 'Done'} className="mt-0.5 shrink-0 text-success" /> : <Circle size={18} aria-label="Not done" className="mt-0.5 shrink-0 text-text-3" />}
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium">{i + 1}. {s.label} <span className="ml-1 text-[11.5px] font-normal text-text-2">{CATEGORY[s.category].label}</span></div>
            {details && !sealed && <div className="text-[12.5px] text-text-2">{s.na ? `Not needed in this run: ${s.detail}` : s.detail}</div>}
            {hints && !sealed && !s.passed && <div className="mt-0.5 flex items-start gap-1 text-[12.5px] text-text-2"><Lightbulb size={13} aria-hidden className="mt-0.5 shrink-0 text-[var(--gold)]" />{s.hint}</div>}
          </div>
          {s.app !== 'workplace' && <Button size="sm" variant="ghost" onClick={() => openApp(s.app)}>Open {s.app === 'crm' ? 'CRM' : s.app[0].toUpperCase() + s.app.slice(1)}</Button>}
        </li>
      ))}
    </ol>
  );
}

function Steps() {
  const engine = useSim(); const run = engine.currentRun()!; const t = engine.template(run.data.scenario_key)!;
  const mode = run.data.mode;
  const steps = engine.steps(run);
  const recovery = run.data.recovery && run.data.scenario_key !== RECOVERY.key ? evaluateSteps({ ...RECOVERY, steps: RECOVERY.steps.filter((s) => s.key !== 'launch_bad') }, engine.view(run)) : null;
  const next = useMemo(() => SCENARIOS.find((s) => s.dependsOn === run.data.scenario_key), [run.data.scenario_key]);
  const [msg, setMsg] = useState<string | null>(null);
  const started = next && engine.runs().some((r) => r.data.scenario_key === next.key);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <StepList steps={steps} hints={mode === 'guided'} details={mode !== 'assessment'} sealed={mode === 'assessment' && !run.data.submitted} />
        {recovery && <><h3 className="text-[15px] font-semibold">Recovery exercise</h3><StepList steps={recovery} hints={mode === 'guided'} details={mode !== 'assessment'} sealed={mode === 'assessment' && !run.data.submitted} /></>}
      </div>
      <aside className="space-y-4">
        <section className="rounded-xl border border-line bg-surface p-4 text-[13px]">
          <h3 className="mb-1 font-semibold">Objectives</h3>
          <ul className="list-disc space-y-0.5 pl-4 text-text-2">{t.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
          <h3 className="mb-1 mt-3 font-semibold">Stakeholders</h3>
          <ul className="space-y-0.5 text-text-2">{t.stakeholders.map((s) => <li key={s.name}><strong className="text-text">{s.name}</strong>, {s.role}</li>)}</ul>
          <Button size="sm" className="mt-3" onClick={() => openApp('mail')}>Read the brief in Mail</Button>
        </section>
        {next && (
          <section className="rounded-xl border border-line bg-surface p-4 text-[13px]">
            <h3 className="font-semibold">Next task</h3>
            <p className="mt-1 text-text-2">{next.title}. It continues in this workspace with the records you already have.</p>
            {started ? <p className="mt-2 text-success">Started.</p> : <Button size="sm" variant="primary" className="mt-2" icon={Play} disabled={engine.ws.workspace.locked} onClick={async () => { const r = await engine.start(next.key, { mode: mode === 'assessment' ? 'guided' : mode }); setMsg(r.ok ? 'Next task started: check Mail for the new brief.' : r.message ?? 'Could not start.'); }}>Continue to the next task</Button>}
            {msg && <p className="mt-2 text-text-2" role="status">{msg}</p>}
          </section>
        )}
      </aside>
    </div>
  );
}

function CoachingFeed() {
  const engine = useSim();
  const items = engine.coaching().filter((c) => !c.data.deferred);
  const deferred = engine.coaching().filter((c) => c.data.deferred).length;
  return (
    <div className="space-y-2">
      {deferred > 0 && <p className="rounded-lg border border-line bg-surface-2 p-3 text-[13px]">Assessment mode: {deferred} coaching note{deferred === 1 ? ' is' : 's are'} held back until you submit.</p>}
      {!items.length && !deferred && <p className="text-[13.5px] text-text-2">No coaching yet. Notes appear here when something needs your attention.</p>}
      {items.map((c) => (
        <div key={c.id} className={cx('flex items-start gap-3 rounded-xl border bg-surface p-3', c.data.resolved ? 'border-line opacity-60' : c.data.severity === 'critical' ? 'border-[color-mix(in_srgb,var(--danger)_45%,transparent)]' : 'border-line')}>
          {c.data.severity === 'info' ? <Sparkles size={16} aria-hidden className="mt-0.5 shrink-0 text-brand" /> : <AlertTriangle size={16} aria-hidden className={cx('mt-0.5 shrink-0', c.data.severity === 'critical' ? 'text-danger-text' : 'text-[var(--gold)]')} />}
          <div className="min-w-0 flex-1 text-[13.5px]"><p>{c.data.message}</p><p className="text-[11.5px] text-text-2">{fmtSim(c.data.at)} · {c.data.app.toUpperCase()}</p></div>
          {!c.data.resolved && <Button size="sm" variant="ghost" onClick={() => void engine.resolveCoaching(c.id)}>Done</Button>}
          <Button size="sm" variant="ghost" onClick={() => openApp(c.data.app === 'workplace' ? 'crm' : c.data.app, c.data.record_id ?? undefined)}>Open</Button>
        </div>
      ))}
    </div>
  );
}

function Assessment() {
  const engine = useSim(); const run = engine.currentRun()!;
  const res = engine.assess(run)!;
  const [msg, setMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<AssessmentRow[]>([]);
  useEffect(() => { void engine.markScoresViewed(); void engine.ws.backend.assessments(engine.ws.workspace.id).then((r) => { if (r.ok) setHistory(r.assessments); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const hide = run.data.mode === 'assessment' && !run.data.submitted;
  const saved = run.data.assessment;
  const official = history.find((h) => h.graded_by === 'server' && h.scenario_key === run.data.scenario_key);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <section className="space-y-3">
        {hide ? <p className="rounded-xl border border-line bg-surface p-4 text-[13.5px]">This is an assessment: your scores are calculated when you submit. Check your work, then submit. Submitting locks this workspace so the result cannot change.</p> : (
          <>
            <div className="flex items-end gap-4 rounded-xl border border-line bg-surface p-4">
              <div><div className="font-display text-[40px] font-semibold leading-none">{res.score}</div><div className="text-[12px] text-text-2">out of 100 (pass mark {engine.template(run.data.scenario_key)!.passMark})</div></div>
              <div className="flex-1 text-[13px]">{res.remediation ? <span className="font-semibold text-danger-text">Remediation required: a compliance violation needs to be fixed whatever the score.</span> : res.passed ? <span className="font-semibold text-success">Passing standard reached.</span> : <span className="text-text-2">Not yet at the passing standard.</span>}</div>
            </div>
            {res.categories.map((c) => (
              <div key={c.key} className="rounded-xl border border-line bg-surface p-4">
                <div className="flex items-center justify-between text-[13.5px]"><span className="font-semibold">{c.label} <span className="font-normal text-text-2">({c.applicable === false ? 'not assessed in this task' : `${c.weight}%`})</span></span><span className="font-semibold">{c.applicable === false ? '–' : `${c.score}/100`}</span></div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-brand" style={{ width: `${c.score}%` }} /></div>
                <ul className="mt-2 space-y-0.5 text-[12.5px]">{c.checks.map((x) => <li key={x.label} className={x.passed ? 'text-text-2' : ''}>{x.na ? '–' : x.passed ? '✓' : '○'} {x.label}{x.na ? ' (not needed in this run)' : !x.passed && x.detail ? `: ${x.detail}` : ''}</li>)}</ul>
              </div>
            ))}
            {res.violations.length > 0 && <div role="alert" className="rounded-xl border border-[color-mix(in_srgb,var(--danger)_45%,transparent)] bg-surface p-4 text-[13px]"><h4 className="font-semibold">Compliance violations</h4><ul className="list-disc pl-4">{res.violations.map((v) => <li key={v}>{v}</li>)}</ul></div>}
          </>
        )}
      </section>
      <aside className="space-y-3 text-[13px]">
        <div className="rounded-xl border border-line bg-surface p-4">
          <h3 className="font-semibold">{run.data.mode === 'assessment' ? 'Submit assessment' : 'Record this result'}</h3>
          <p className="mt-1 text-text-2">{run.data.mode === 'assessment' ? (engine.ws.backend.grade ? 'Your saved work is graded on the server, and the workspace becomes read-only.' : 'Offline preview: there is no grading server here, so the result is saved in this browser as practice only.') : 'Saves the current score to your record as a practice result. You can keep working and record again.'}</p>
          <Button className="mt-2" variant="primary" disabled={engine.ws.workspace.locked} onClick={async () => {
            const r = await engine.submit(run);
            if (!r) return setMsg('Nothing to submit.');
            if ('error' in r) return setMsg(r.error ?? 'Failed.');
            const score = `${r.result.score}/100${r.result.remediation ? ', remediation required' : r.result.passed ? ', passed' : ', not yet passed'}`;
            setMsg(r.gradedBy === 'server'
              ? `Graded on the server: ${score}.${r.integrityOk === false ? ' The scenario\'s hidden data had been changed, so this attempt cannot pass.' : ''}${r.locked ? ' Workspace locked.' : ''}`
              : run.data.mode === 'assessment'
                ? `Saved in this browser as a practice result: ${score}. It is not formal evidence: formal assessments are graded on the server when you are signed in.${r.locked ? ' Workspace locked.' : ''}`
                : `Saved as a practice result: ${score} (calculated in your browser).`);
            void engine.ws.backend.assessments(engine.ws.workspace.id).then((x) => { if (x.ok) setHistory(x.assessments); });
          }}>{run.data.mode === 'assessment' ? 'Submit for assessment' : 'Record result'}</Button>
          {msg && <p className="mt-2" role="status">{msg}</p>}
        </div>
        {official ? <div className="rounded-xl border border-line bg-surface p-4"><h3 className="font-semibold">Official result</h3><p className="text-text-2">{official.score}/100, graded on the server{official.remediation ? ' · remediation required' : official.passed ? ' · passed' : ' · not yet passed'}{official.integrity_ok === false ? ' · hidden scenario data was changed' : ''}</p></div>
          : saved && <div className="rounded-xl border border-line bg-surface p-4"><h3 className="font-semibold">Saved result</h3><p className="text-text-2">{saved.score}/100 on {fmtSim(saved.at)}{saved.remediation ? ' · remediation required' : saved.passed ? ' · passed' : ''} · calculated in your browser</p></div>}
        {history.length > 0 && <div className="rounded-xl border border-line bg-surface p-4"><h3 className="font-semibold">History</h3><ul className="text-text-2">{history.map((h) => <li key={h.id}>{new Date(h.submitted_at).toLocaleString('en-GB')}: {h.score}/100 ({MODES.find((m) => m.key === h.mode)?.label ?? h.mode}, {h.graded_by === 'server' ? 'graded on the server' : 'browser, practice only'})</li>)}</ul></div>}
      </aside>
    </div>
  );
}

function Snapshots() {
  const engine = useSim(); const ws = engine.ws;
  const [list, setList] = useState<SnapshotInfo[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const reload = () => { void ws.backend.snapshots(ws.workspace.id).then((r) => { if (r.ok) setList(r.snapshots); }); };
  useEffect(reload, [ws.workspace.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-3 text-[13.5px]">
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-line bg-surface p-4">
        <Field label="Snapshot name"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Before launching the campaign" /></Field>
        <Button icon={Camera} disabled={ws.workspace.locked} onClick={async () => { const r = await ws.backend.snapshot(ws.workspace.id, label.trim() || 'Manual snapshot', 'manual'); setMsg(r.ok ? `Snapshot saved (${r.records} records).` : r.error.message); setLabel(''); reload(); }}>Save snapshot</Button>
      </div>
      {msg && <p role="status">{msg}</p>}
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {!list.length && <li className="px-4 py-3 text-text-2">No snapshots yet.</li>}
        {list.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
            <History size={15} aria-hidden className="text-text-2" />
            <div className="min-w-0 flex-1"><div className="font-medium">{s.label}</div><div className="text-[12px] text-text-2">{new Date(s.created_at).toLocaleString('en-GB')} · {s.records} records · {s.kind.replace(/_/g, ' ')}</div></div>
            <Button size="sm" variant="ghost" icon={RotateCcw} disabled={ws.workspace.locked} onClick={async () => { const r = await ws.backend.restore(s.id); if (r.ok) await ws.load(); setMsg(r.ok ? `Restored "${s.label}". Your previous state was saved as a snapshot first.` : r.error.message); reload(); }}>Restore</Button>
            <Button size="sm" variant="ghost" icon={GitBranch} onClick={async () => { const r = await ws.backend.branch(s.id, `Branch of ${s.label}`, 'task'); if (r.ok) await ws.switchWorkspace(r.workspace.id); setMsg(r.ok ? `Opened a new workspace from "${s.label}". Try a different approach there; the original is unchanged.` : r.error.message); }}>Branch</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The approved dataset issued for the open scenario workspace (server registry, or this browser offline). */
function DatasetLine() {
  const ws = useWorkplace();
  const [inst, setInst] = useState<DatasetInstance | null | undefined>(undefined);
  const id = ws.workspace.id;
  useEffect(() => {
    let live = true;
    if (!id) { setInst(null); return; }
    void ws.backend.datasetInstance(id).then(async (r) => {
      let i = r.ok ? r.instance : null;
      if (!i) { const x = await ws.backend.issueDataset(id); i = x.ok ? x.instance : null; } // older workspaces get theirs on first open
      if (live) setInst(i);
    });
    return () => { live = false; };
  }, [ws.backend, id]);
  if (inst === undefined) return null;
  if (!inst) return <p className="mt-3 text-[12.5px] text-text-2">No approved dataset is attached to this workspace yet.</p>;
  return (
    <div className="mt-3 rounded-lg border border-line bg-surface-2 p-3 text-[12.5px]">
      <div><strong>Approved dataset:</strong> {inst.title} ({inst.company}), version {inst.version}, {inst.rows} rows · fingerprint <code>{inst.fingerprint.slice(0, 12)}</code></div>
      <div className="text-text-2">Use only this data. You may {inst.permitted_transformations.join(', ').replace(/_/g, ' ')}; personal or outside contact details are blocked.</div>
      {(inst.imports?.length ?? 0) > 0 && <ul className="mt-1 text-text-2">{inst.imports!.slice(0, 5).map((m, i) => <li key={i}>Import {m.file || 'file'}: {m.rows} rows, {DATASET_RESULT[m.matched] ?? m.matched}</li>)}</ul>}
    </div>
  );
}
const DATASET_RESULT: Record<string, string> = { approved: 'matches the approved dataset', approved_subset: 'part of the approved dataset', partly_unapproved: 'contains rows that are not in the approved dataset', no_dataset: 'no approved dataset to compare with' };

function Library({ env, isAdmin }: { env?: EnvKey; isAdmin: boolean }) {
  const engine = useSim(); const ws = engine.ws;
  const [pick, setPick] = useState<ScenarioTemplate | null>(null);
  const { list, reload } = useWorkspaces();
  const [access, setAccess] = useState<EnvAccess | null>(null);
  useEffect(() => { let live = true; void ws.backend.envAccess().then((r) => { if (live && r.ok) setAccess(r); }); return () => { live = false; }; }, [ws.backend]);
  const envModes = env ? (envByKey(env)?.modes ?? []) as Mode[] : null;
  // The server decides which scenarios the subscription includes; students only see those.
  const allowed = (key: string) => access?.scenarios[key]?.allowed !== false;
  const tasks = list.filter((w) => w.id && w.status !== 'archived' && (!env || (w.environment ?? 'simulation') === env));
  return (
    <section className="space-y-3">
      <h3 className="text-[16px] font-semibold">Scenario library</h3>
      <div className="grid gap-3 md:grid-cols-2">
        {[...SCENARIOS, ...engine.customTemplates].filter((s) => s.workspace !== 'continue' && (isAdmin || allowed(s.key))).map((s) => (
          <article key={s.key} className="flex flex-col rounded-xl border border-line bg-surface p-4">
            <div className="text-[11.5px] font-semibold uppercase tracking-wide text-text-2">{s.programme} · Level {s.level} · {LEVEL_NAMES[s.level - 1] ?? ''}</div>
            <div className="text-[11.5px] text-text-2">Difficulty within the level: {s.difficulty}</div>
            <h4 className="mt-0.5 text-[15px] font-semibold">{s.title}</h4>
            <p className="mt-1 flex-1 text-[13px] text-text-2">{s.objectives.join('. ')}.</p>
            <p className="mt-2 text-[12px] text-text-2">{s.steps.length} steps · apps: {s.apps.join(', ')}</p>
            {isAdmin && !allowed(s.key) && <p className="mt-2 text-[12px] text-text-2">Students on the previewed package do not get this scenario: {access?.scenarios[s.key]?.reason ?? 'not included'}.</p>}
            <div className="mt-3"><Button variant="primary" icon={Play} onClick={() => setPick(s)}>Start</Button></div>
          </article>
        ))}
      </div>
      {tasks.length > 0 && (
        <div className="rounded-xl border border-line bg-surface p-4 text-[13px]">
          <h4 className="mb-2 font-semibold">Your scenario workspaces</h4>
          <ul className="space-y-1">{tasks.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1">{w.title} <span className="text-text-2">· {w.type}{w.locked ? ' · submitted' : ''} · {w.records ?? 0} records</span></span>
              {ws.workspace.id === w.id ? <Pill className="border-line">Open</Pill> : <Button size="sm" variant="ghost" onClick={() => void ws.switchWorkspace(w.id)}>Open</Button>}
              {ws.workspace.id !== w.id && <Button size="sm" variant="ghost" icon={Archive} onClick={async () => { await ws.backend.archiveWorkspace(w.id!); reload(); }}>Archive</Button>}
            </li>))}</ul>
        </div>
      )}
      {pick && <StartModal t={pick} modes={envModes} onClose={() => setPick(null)} />}
    </section>
  );
}

function StartModal({ t, modes, onClose }: { t: ScenarioTemplate; modes: Mode[] | null; onClose: () => void }) {
  const engine = useSim();
  const offered = MODES.filter((m) => !modes || modes.includes(m.key));
  const [mode, setMode] = useState<Mode>(offered[0]?.key ?? 'guided');
  const [seed, setSeed] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Start: ${t.title}`} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={async () => { setBusy(true); const r = await engine.start(t.key, { mode, seed }); setBusy(false); if (r.ok) { onClose(); openApp('mail'); } else setErr(r.message ?? 'Could not start.'); }}>{busy ? 'Preparing…' : 'Start scenario'}</Button></>}>
      <div className="space-y-3 text-[13.5px]">
        <p>A new {mode === 'assessment' ? 'assessment' : 'task'} workspace is created in the {envByKey(envOfMode(mode))?.name} for this scenario, with its own approved dataset. Your programme workspace and other scenarios are not changed.</p>
        <fieldset><legend className="mb-1 font-semibold">Mode</legend>
          {offered.map((m) => <label key={m.key} className="flex items-start gap-2 py-0.5"><input type="radio" name="mode" checked={mode === m.key} onChange={() => setMode(m.key)} className="mt-1" /><span><strong>{m.label}</strong> <span className="text-text-2">{m.help}</span></span></label>)}
        </fieldset>
        <Field label="Seed (optional)" hint="The same seed gives the same leads and behaviour, so an exercise can be repeated or compared. Leave empty for a new one."><Input value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="e.g. cohort-12" /></Field>
        {err && <p role="alert" className="text-danger-text">{err}</p>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ admin: minimal scenario builder preview
function Builder() {
  const engine = useSim();
  const [base, setBase] = useState(SCENARIOS[0].key);
  const src = SCENARIOS.find((s) => s.key === base)!;
  const [title, setTitle] = useState(src.title);
  const [brief, setBrief] = useState(src.brief.body);
  const [size, setSize] = useState(src.starting.dataset ?? 0);
  const [auth, setAuth] = useState(src.starting.domain?.auth ?? 'none');
  const [limit, setLimit] = useState(src.starting.mailboxLimit);
  const [checks, setChecks] = useState(src.steps.map((s) => s.key));
  const [seed, setSeed] = useState('preview');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setTitle(src.title); setBrief(src.brief.body); setSize(src.starting.dataset ?? 0); setAuth(src.starting.domain?.auth ?? 'none'); setLimit(src.starting.mailboxLimit); setChecks(src.steps.map((s) => s.key)); }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  const ds = useMemo(() => (size ? generateDataset(seed || 'preview', size, new Date().toISOString()) : null), [seed, size]);
  return (
    <section className="space-y-3 rounded-xl border border-dashed border-line bg-surface p-4 text-[13.5px]">
      <h3 className="text-[16px] font-semibold">Scenario builder (administrator preview)</h3>
      <p className="text-text-2">Combine an existing template, dataset, starting conditions and checks from the shared library into a new exercise, without changing application code. Custom scenarios built here last for this browser session only.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Start from"><Select value={base} onChange={(e) => setBase(e.target.value)}>{SCENARIOS.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}</Select></Field>
        <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Lead dataset size"><Input type="number" min={0} max={400} value={size} onChange={(e) => setSize(Math.max(0, Math.min(400, Number(e.target.value))))} /></Field>
        <Field label="Domain authentication at start"><Select value={auth} onChange={(e) => setAuth(e.target.value as typeof auth)}><option value="none">None</option><option value="partial">Partial (broken SPF)</option><option value="full">Full</option></Select></Field>
        <Field label="Mailbox daily limit"><Input type="number" min={1} max={1000} value={limit} onChange={(e) => setLimit(Number(e.target.value))} /></Field>
        <Field label="Preview seed"><Input value={seed} onChange={(e) => setSeed(e.target.value)} /></Field>
      </div>
      <Field label="Manager brief"><TextArea rows={5} value={brief} onChange={(e) => setBrief(e.target.value)} /></Field>
      <fieldset><legend className="mb-1 font-semibold">Steps and checks</legend>
        <div className="grid gap-1 md:grid-cols-2">{src.steps.map((s) => <label key={s.key} className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={checks.includes(s.key)} onChange={(e) => setChecks((c) => (e.target.checked ? [...c, s.key] : c.filter((x) => x !== s.key)))} /><span>{s.label} <span className="text-text-2">({CHECKS[s.check.type]?.label})</span></span></label>)}</div>
      </fieldset>
      {ds && <div className="rounded-lg bg-surface-2 p-3"><div className="font-semibold">Dataset preview (seed "{seed}")</div><p className="text-text-2">{ds.rows.length - 1} CSV rows: {Object.entries(ds.counts).map(([k, v]) => `${v} ${k.replace(/([A-Z])/g, ' $1').toLowerCase()}`).join(', ')}.</p><pre className="mt-2 max-h-40 overflow-auto text-[11.5px]">{ds.csv.split('\n').slice(0, 8).join('\n')}</pre></div>}
      <Button variant="primary" onClick={() => { const key = `custom.${Date.now()}`; engine.customTemplates = [...engine.customTemplates, { ...src, key, title, brief: { ...src.brief, body: brief }, starting: { ...src.starting, dataset: size || null, domain: src.starting.domain ? { ...src.starting.domain, auth } : null, mailboxLimit: limit }, steps: src.steps.filter((s) => checks.includes(s.key)) }]; setMsg(`"${title}" added to the library for this session.`); }}>Add to library (this session)</Button>
      {msg && <p role="status">{msg}</p>}
      <AdminReview />
    </section>
  );
}

function AdminReview() {
  const ws = useWorkplace();
  const [rows, setRows] = useState<{ assessments: (AssessmentRow & { owner_id: string; seed: string | null })[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!(ws.backend instanceof SupabaseBackend)) return <p className="text-[12.5px] text-text-2">Reviewing students' submissions needs the connected Lab (not available offline).</p>;
  const be = ws.backend;
  return (
    <div className="space-y-2">
      <Button size="sm" onClick={async () => { const r = await be.adminReview(50); if (r.ok) { setRows(r); setErr(null); } else setErr(r.error.message); }}>Review recent submissions</Button>
      {err && <p className="text-danger-text">{err}</p>}
      {rows && (rows.assessments.length ? <table className="w-full text-[12.5px]"><thead><tr className="text-left text-text-2"><th>Submitted</th><th>Student</th><th>Scenario</th><th>Mode</th><th>Score</th><th>Result</th><th>Seed</th></tr></thead>
        <tbody>{rows.assessments.map((a) => <tr key={a.id} className="border-t border-line"><td>{new Date(a.submitted_at).toLocaleString('en-GB')}</td><td>{a.owner_id.slice(0, 8)}</td><td>{a.scenario_key}</td><td>{a.mode}</td><td>{a.score}</td><td>{a.remediation ? 'Remediation' : a.passed ? 'Passed' : 'Not passed'}</td><td>{a.seed}</td></tr>)}</tbody></table>
        : <p className="text-text-2">No submissions yet.</p>)}
    </div>
  );
}
