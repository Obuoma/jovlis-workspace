/**
 * Academy, Playbook and Watch and Build, shown as tabs in the existing workplace side panel so students
 * learn without leaving their workspace. Uses the panel's existing look; nothing in the applications moves.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Circle, Eye, GraduationCap, Hammer, Lock, Play, Target } from 'lucide-react';
import { Button } from '../design-system/components/ui';
import { useSim } from '../workplace/context';
import { openApp } from '../workplace/nav';
import { ACADEMY, LESSON_PATHS, SEQUENCE } from './academy';
import { KIND_LABEL, playbookFor, type Article } from './playbook';
import { WATCH, WB_ALONG, WB_TURN, mistakeHelp, yourTurnOutcome, type StepState } from './watchBuild';
import { clearHighlight, findButton, highlight, pointAndClick } from './highlight';

export const MODE_LABEL: Record<string, string> = { guided: 'Guided practice', free: 'Free practice', workplace: 'Workplace simulation', assessment: 'Assessment' };

/** True while an Assessment-mode run is open and not yet submitted. */
export function useAssessmentLock() {
  const engine = useSim(); const run = engine.ws.status === 'ready' ? engine.currentRun() : undefined;
  return !!run && run.data.mode === 'assessment' && !run.data.submitted;
}

const Draft = ({ status }: { status: string }) => status === 'approved' ? null : <span className="ml-1 rounded border border-line px-1 text-[10.5px] font-semibold uppercase tracking-wide text-text-2">{status === 'in_review' ? 'In review' : 'Draft'}</span>;
const Awaiting = () => <p className="rounded-lg border border-line p-3 text-text-2">These learning materials are waiting for academic approval and will appear here once they are approved.</p>;

function Para({ text }: { text: string[] }) {
  const out: JSX.Element[] = []; let list: string[] = [];
  const flush = () => { if (list.length) out.push(<ul key={out.length} className="list-disc space-y-0.5 pl-5">{list.map((l) => <li key={l}>{l}</li>)}</ul>); list = []; };
  for (const t of text) { if (t.startsWith('- ')) list.push(t.slice(2)); else { flush(); out.push(<p key={out.length}>{t}</p>); } }
  flush(); return <div className="space-y-1.5">{out}</div>;
}

// ------------------------------------------------------------------ Academy
export function AcademyTab({ appKey, reviewer }: { appKey: string | null; reviewer: boolean }) {
  const [pick, setPick] = useState<string>(appKey && ACADEMY[appKey] ? appKey : 'crm');
  useEffect(() => { if (appKey && ACADEMY[appKey]) setPick(appKey); }, [appKey]);
  const a = ACADEMY[pick];
  if (!reviewer && a.status !== 'approved') return <Awaiting />;
  const path = LESSON_PATHS.find((p) => a.lessons.includes(p.lesson));
  const sec = (t: string, body: JSX.Element) => <section><h4 className="mb-1 font-semibold">{t}</h4>{body}</section>;
  return (
    <div className="space-y-4">
      <label className="block"><span className="sr-only">Application</span>
        <select aria-label="Academy application" value={pick} onChange={(e) => setPick(e.target.value)} className="h-8 w-full rounded-md border border-line bg-surface-2 px-2 text-[13px]">
          {Object.values(ACADEMY).map((x) => <option key={x.app} value={x.app}>{x.title}</option>)}
        </select>
      </label>
      <div><div className="font-semibold">{a.title}<Draft status={a.status} /></div><p className="mt-1 text-text-2">Complements the lecture: it shows how the tool is used at work. Linked lessons: {a.lessons.join(', ')}.</p></div>
      {sec('What it does', <p>{a.what}</p>)}
      {sec('Why businesses use it', <p>{a.why}</p>)}
      {sec('Professional terminology', <dl className="space-y-1">{a.terms.map(([t, d]) => <div key={t}><dt className="inline font-medium">{t}: </dt><dd className="inline text-text-2">{d}</dd></div>)}</dl>)}
      {sec('Important features', <ul className="list-disc space-y-0.5 pl-5">{a.features.map((f) => <li key={f}>{f}</li>)}</ul>)}
      {a.steps.map((s) => <section key={s.title}><h4 className="mb-1 font-semibold">Step by step: {s.title}</h4><ol className="list-decimal space-y-0.5 pl-5">{s.items.map((i) => <li key={i}>{i}</li>)}</ol></section>)}
      {sec('Practical example', <p>{a.example}</p>)}
      {sec('Common mistakes', <ul className="list-disc space-y-0.5 pl-5">{a.mistakes.map((f) => <li key={f}>{f}</li>)}</ul>)}
      {sec('Industry best practice', <ul className="list-disc space-y-0.5 pl-5">{a.practices.map((f) => <li key={f}>{f}</li>)}</ul>)}
      {sec('Security', <ul className="list-disc space-y-0.5 pl-5">{a.security.map((f) => <li key={f}>{f}</li>)}</ul>)}
      {sec('Troubleshooting', <dl className="space-y-1">{a.troubleshooting.map(([q, s]) => <div key={q}><dt className="font-medium">{q}</dt><dd className="text-text-2">{s}</dd></div>)}</dl>)}
      {path && sec(`Learning sequence for ${path.lesson}`, <ol className="space-y-0.5">{SEQUENCE.map(([k, label], i) => { const where = path.stages[k]; return <li key={k} className={where ? '' : 'text-text-3'}>{i + 1}. {label}{where ? <span className="text-text-2">: {where}</span> : ' (not used in this lesson)'}</li>; })}</ol>)}
      {reviewer && a.sources.length > 0 && sec('Sources for the reviewer', <ul className="list-disc space-y-0.5 break-all pl-5 text-text-2">{a.sources.map((s) => <li key={s}>{s}</li>)}</ul>)}
    </div>
  );
}

// ------------------------------------------------------------------ Playbook
export function PlaybookTab({ appKey, reviewer }: { appKey: string | null; reviewer: boolean }) {
  const engine = useSim(); const locked = useAssessmentLock();
  const run = engine.ws.status === 'ready' ? engine.currentRun() : undefined;
  const next = run ? engine.steps(run).filter((s) => !s.passed).slice(0, 2).map((s) => s.key) : [];
  const { articles, hidden, rank } = playbookFor({ app: appKey, stepKeys: next, assessment: locked });
  const [open, setOpen] = useState<Article | null>(null);
  const shown = reviewer ? articles : articles.filter((a) => a.status === 'approved');
  if (open) return <div className="space-y-2"><Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Back to the Playbook</Button><div className="text-[11.5px] uppercase tracking-wide text-text-2">{KIND_LABEL[open.kind]}</div><h4 className="font-semibold">{open.title}<Draft status={open.status} /></h4><Para text={open.body} />{open.from && reviewer && <p className="text-[12px] text-text-2">Adapted from the previous workspace: {open.from}.</p>}</div>;
  return (
    <div className="space-y-3">
      {locked && <p className="rounded-lg border border-line p-3 text-text-2">Assessment mode: {hidden} article{hidden === 1 ? '' : 's'} that would show how graded steps are done {hidden === 1 ? 'is' : 'are'} hidden until you submit. Terminology, security and communication guidance stay available.</p>}
      {!reviewer && shown.length === 0 ? <Awaiting /> : (
        <ul className="space-y-1.5">{shown.map((a) => (
          <li key={a.id}><button className="w-full rounded-md border border-line p-2.5 text-left hover:bg-surface-2" onClick={() => setOpen(a)}>
            <div className="font-medium">{a.title}<Draft status={a.status} /></div>
            <div className="text-[12px] text-text-2">{KIND_LABEL[a.kind]}{rank(a) === 0 ? ' · for your next step' : rank(a) === 1 ? ' · for this application' : ''}</div>
          </button></li>
        ))}</ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Watch and Build
type Phase = 'menu' | 'watch' | 'along' | 'turn';
export function WatchBuildTab({ reviewer }: { reviewer: boolean }) {
  const engine = useSim(); const ws = engine.ws; const locked = useAssessmentLock();
  const run = ws.status === 'ready' ? engine.currentRun() : undefined;
  const key = run?.data.scenario_key;
  const phase: Phase = !run ? 'menu' : key === WB_TURN.key ? 'turn' : key === WB_ALONG.key ? (ws.workspace.type === 'demo' ? 'watch' : 'along') : 'menu';
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [idx, setIdx] = useState(0); const [done, setDone] = useState<Record<string, 'ui' | 'direct'>>({});
  const [checked, setChecked] = useState<ReturnType<typeof yourTurnOutcome> | null>(null);
  const prevWs = useRef<string | null>(null);
  const steps: StepState[] = run && (phase === 'watch' || phase === 'along' || phase === 'turn') ? engine.steps(run) : [];
  const passedNow = Object.fromEntries(steps.map((s) => [s.key, s.passed]));
  const before = useRef<Record<string, boolean>>({});
  const runId = useRef<string | null>(null);
  if ((run?.id ?? null) !== runId.current) { runId.current = run?.id ?? null; before.current = {}; } // a new run starts with a clean slate
  const help = useMemo(() => (phase === 'along' ? mistakeHelp(engine, steps, before.current) : []), [phase, ws.snapshot()]); // eslint-disable-line react-hooks/exhaustive-deps
  // remember every step that has passed in this session, so undoing one is explained until it is fixed again
  useEffect(() => { for (const [k, v] of Object.entries(passedNow)) if (v) before.current[k] = true; });
  useEffect(() => () => clearHighlight(), []);
  if (!reviewer) return <Awaiting />;
  if (locked) return <p className="rounded-lg border border-line p-3 text-text-2"><Lock size={13} className="mr-1 inline" aria-hidden />Watch and Build is closed while an assessment is open.</p>;

  const start = async (which: 'watch' | 'along' | 'turn') => {
    setBusy(true); setMsg(null); setIdx(0); setDone({}); setChecked(null);
    if (!prevWs.current) prevWs.current = ws.workspace.id;
    const t = which === 'turn' ? WB_TURN : WB_ALONG;
    const r = await engine.start(t.key, which === 'watch'
      ? { mode: 'guided', type: 'demo', seed: 'watch-demo', title: 'Watch: import and clean a list (demonstration)' }
      : { mode: which === 'along' ? 'guided' : 'free', type: 'task', title: which === 'along' ? 'Build Along: import and clean a list' : 'Your Turn: partner referral list' });
    setBusy(false);
    if (!r.ok) { setMsg(r.message ?? 'Could not start.'); return; }
    openApp(which === 'watch' ? 'crm' : 'mail');
  };
  const back = async () => { clearHighlight(); await ws.switchWorkspace(prevWs.current); prevWs.current = null; };
  const file = run ? engine.template(run.data.scenario_key)?.starting.fileName ?? '' : '';

  const play = async () => {
    const st = WATCH[idx]; setBusy(true);
    let viaUi = true;
    if (st.key === 'brief') { openApp('mail'); await new Promise((r) => setTimeout(r, 900)); await st.fallback(engine, file); await new Promise((r) => setTimeout(r, 900)); openApp('crm'); }
    for (const a of st.ui) {
      const ok = a.rail
        ? await pointAndClick(() => findButton(a.rail!, { startsWith: true, last: true }), `Open ${a.rail}`, 700)
        : await pointAndClick(() => findButton(a.click === '@file' ? file : a.click!, { startsWith: a.startsWith, last: a.last }), st.say.split('. ')[0] + '.');
      if (!ok && !a.optional) { viaUi = false; break; }
    }
    if (!viaUi || !engine.steps(run).find((s) => s.key === st.key)?.passed) { await st.fallback(engine, file); }
    setDone((d) => ({ ...d, [st.key]: viaUi ? 'ui' : 'direct' })); setBusy(false);
  };
  const showMe = (k: string) => {
    const st = WATCH.find((w) => w.key === k); const a = st?.ui.find((x) => x.click && x.click !== '@file') ?? st?.ui[0];
    if (!st || !a) return;
    const rail = st.ui.find((x) => x.rail);
    const target = findButton(a.click ?? a.rail!, { startsWith: a.startsWith ?? !!a.rail, last: a.last ?? !!a.rail }) ?? (rail ? findButton(rail.rail!, { startsWith: true, last: true }) : null);
    if (target) highlight(target, steps.find((s) => s.key === k)?.hint ?? ''); else { openApp('crm'); setMsg('Open the CRM, then press "Show me where" again.'); }
    setTimeout(clearHighlight, 3500);
  };

  if (phase === 'menu') return (
    <div className="space-y-3">
      <div><div className="font-semibold">Import and clean a contact list<Draft status="draft" /></div><p className="text-text-2">Lesson crm-operations-m2-l4 · CRM · about 25 minutes. Three stages, each in its own workspace; your other work is not touched.</p></div>
      <ol className="space-y-2">
        <li className="rounded-md border border-line p-2.5"><div className="flex items-center gap-1.5 font-medium"><Eye size={14} aria-hidden />1. Watch</div><p className="text-text-2">The instructor does it in the real CRM. Each control is highlighted and the reason explained. Not graded.</p><Button size="sm" className="mt-1.5" icon={Play} disabled={busy} onClick={() => void start('watch')}>Start Watch</Button></li>
        <li className="rounded-md border border-line p-2.5"><div className="flex items-center gap-1.5 font-medium"><Hammer size={14} aria-hidden />2. Build Along</div><p className="text-text-2">You do the same task. Each step is checked against your saved records, with help when something goes wrong. Guided practice.</p><Button size="sm" className="mt-1.5" icon={Play} disabled={busy} onClick={() => void start('along')}>Start Build Along</Button></li>
        <li className="rounded-md border border-line p-2.5"><div className="flex items-center gap-1.5 font-medium"><Target size={14} aria-hidden />3. Your Turn</div><p className="text-text-2">A similar list with different people and problems, and no step-by-step instructions. Your records are checked when you ask. Free practice.</p><Button size="sm" className="mt-1.5" icon={Play} disabled={busy} onClick={() => void start('turn')}>Start Your Turn</Button></li>
      </ol>
      {msg && <p role="status">{msg}</p>}
    </div>
  );

  const header = (label: string, sub: string) => <div className="rounded-lg bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] p-2.5"><div className="text-[11.5px] font-semibold uppercase tracking-wide text-text-2">Mode</div><div className="font-semibold">{label}</div><p className="text-[12.5px] text-text-2">{sub}</p></div>;
  const backBtn = <Button size="sm" variant="ghost" onClick={() => void back()}>Leave and return to my workspace</Button>;

  if (phase === 'watch') {
    const st = WATCH[Math.min(idx, WATCH.length - 1)]; const finished = idx >= WATCH.length;
    return (
      <div className="space-y-3">
        {header('Watch: demonstration', 'Not graded. The instructor works in a demonstration workspace.')}
        <ol className="space-y-1">{WATCH.map((w, i) => <li key={w.key} className={i === idx ? 'font-semibold' : 'text-text-2'}>{done[w.key] ? <CheckCircle2 size={13} className="mr-1 inline text-success" aria-label="Shown" /> : <Circle size={13} className="mr-1 inline" aria-hidden />}{i + 1}. {steps.find((s) => s.key === w.key)?.label ?? w.key}</li>)}</ol>
        {!finished ? <section className="rounded-md border border-line p-2.5"><p>{st.say}</p><p className="mt-1 text-text-2"><strong>Why:</strong> {st.why}</p>
          <div className="mt-2 flex gap-2">{!done[st.key] ? <Button size="sm" variant="primary" icon={Play} disabled={busy} onClick={() => void play()}>{busy ? 'Working…' : 'Show this step'}</Button> : <Button size="sm" variant="primary" onClick={() => setIdx(idx + 1)}>Next step</Button>}</div>
          {done[st.key] === 'direct' && <p className="mt-1 text-[12px] text-text-2">The control was not on screen, so the step was applied directly; the result in the CRM is the same.</p>}
        </section> : <section className="rounded-md border border-line p-2.5"><p className="font-semibold">Demonstration complete.</p><p className="text-text-2">{steps.filter((s) => s.passed).length} of {steps.length} checks pass in the demonstration workspace. Now try it yourself in Build Along.</p><Button size="sm" className="mt-2" icon={Hammer} onClick={() => void start('along')}>Start Build Along</Button></section>}
        {backBtn}
      </div>
    );
  }
  if (phase === 'along') {
    const cur = steps.find((s) => !s.passed);
    return (
      <div className="space-y-3">
        {header('Build Along: guided practice', 'Your own task workspace. Every step is checked against your saved records.')}
        {help.length > 0 && <section role="alert" className="rounded-md border border-[color-mix(in_srgb,var(--danger)_40%,transparent)] p-2.5"><div className="font-semibold">Something to fix</div><ul className="list-disc pl-5">{help.map((h) => <li key={h}>{h}</li>)}</ul></section>}
        <ol className="space-y-1.5">{steps.map((s, i) => (
          <li key={s.key} className={s === cur ? 'rounded-md border border-line p-2' : ''}>
            <div className={s.passed ? 'text-text-2' : 'font-medium'}>{s.passed ? <CheckCircle2 size={13} className="mr-1 inline text-success" aria-label="Done" /> : <Circle size={13} className="mr-1 inline" aria-label="Not done" />}{i + 1}. {s.label}</div>
            {s === cur && <><p className="mt-0.5 text-text-2">{s.detail}</p><p className="mt-0.5">{s.hint}</p>{WATCH.find((w) => w.key === s.key)?.ui.length ? <Button size="sm" variant="ghost" className="mt-1" onClick={() => showMe(s.key)}>Show me where</Button> : null}</>}
          </li>
        ))}</ol>
        {!cur && <p className="font-semibold text-success">All steps pass on your records. Next: Your Turn, with a different list and no instructions.</p>}
        {!cur && <Button size="sm" icon={Target} onClick={() => void start('turn')}>Start Your Turn</Button>}
        {msg && <p role="status">{msg}</p>}
        {backBtn}
      </div>
    );
  }
  // your turn
  return (
    <div className="space-y-3">
      {header('Your Turn: free practice', 'No step-by-step instructions. Read the request in Mail and do the job your way.')}
      <p className="text-text-2">When you think the list is ready, check your work. Only the records count, not which buttons you used.</p>
      <Button size="sm" variant="primary" icon={GraduationCap} onClick={() => setChecked(yourTurnOutcome(engine.steps(run!)))}>Check my work</Button>
      {checked && <section className="rounded-md border border-line p-2.5"><div className="font-semibold">{checked.met} of {checked.total} outcomes met ({checked.score}%)</div>
        {checked.missing.length ? <ul className="mt-1 list-disc pl-5 text-text-2">{checked.missing.map((m) => <li key={m}>{m}</li>)}</ul> : <p className="text-success">The list is clean and safe to use.</p>}
        <p className="mt-1 text-[12px] text-text-2">Practice feedback only: formal grades come from Assessment mode and are calculated on the server.</p></section>}
      {backBtn}
    </div>
  );
}
