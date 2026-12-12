/**
 * Authoritative grading, written once and run in two places:
 *   - on the server (Edge Function `lab-grade`, bundled from this file), which is the only source of formal
 *     grades: it reads the student's saved records from the database itself;
 *   - in the browser, for practice feedback only.
 *
 * The browser creates the fictional people when a scenario starts, so their hidden "ground truth" (which
 * addresses are dead, who opted out, ICP fit, aliases) could be edited by a determined student. The
 * server therefore regenerates that ground truth from the workspace seed it stored when the workspace was
 * created and grades against the regenerated values. Any mismatch is reported as an integrity failure and
 * the attempt cannot pass.
 */
import type { Activity, Rec } from '../workplace/store';
import type { AssessmentResult, Persona, ScenarioRun, SimClock, Suppression } from './types';
import { assessScenario, scenarioByKey, type View } from './scenarios';
import { isSuppressed } from './deliverability';
import { generateDataset } from './world';
import '../learn/exercises';

export const GRADER_VERSION = 'grade-2026-12-12.1';

export interface GradeInput {
  records: Rec[];
  activity: Activity[];
  workspace: { id: string | null; seed: string | null; scenario_key: string | null; type: string | null };
  /** wall-clock time on the grading machine; the virtual clock offset is added from the saved clock record */
  realNow: string;
  runId?: string | null;
}
export interface GradeOutput {
  ok: boolean; error?: string;
  scenario_key?: string; mode?: string; run_id?: string;
  result?: AssessmentResult;
  integrity: { seed_checked: boolean; personas: number; mismatches: string[] };
  grader: string;
}

const TRUTH: (keyof Persona)[] = ['true_email', 'mailbox', 'do_not_contact', 'icp_fit', 'wrong_contact'];

export function gradeWorkspace(inp: GradeInput): GradeOutput {
  const live = inp.records.filter((r) => !r.deleted);
  const list = <T,>(k: string) => live.filter((r) => r.kind === k) as unknown as Rec<T>[];
  const runs = list<ScenarioRun>('scenario_run').sort((a, b) => a.data.started_at.localeCompare(b.data.started_at));
  const run = inp.runId ? runs.find((r) => r.id === inp.runId) : runs.filter((r) => !r.data.submitted).pop() ?? runs[runs.length - 1];
  const base = { integrity: { seed_checked: false, personas: 0, mismatches: [] as string[] }, grader: GRADER_VERSION };
  if (!run) return { ok: false, error: 'no_scenario_run', ...base };
  const t = scenarioByKey(run.data.scenario_key);
  if (!t) return { ok: false, error: 'unknown_scenario', ...base };

  // ground truth: regenerate from the seed the server stored for this workspace
  let personas = list<Persona>('persona');
  const integrity = { seed_checked: false, personas: personas.length, mismatches: [] as string[] };
  // the run that created the contacts: this one, or (for a task that continues an earlier one) the first earlier run with a dataset
  const ownerRun = t.starting.dataset ? run : runs.find((r) => scenarioByKey(r.data.scenario_key)?.starting.dataset);
  const datasetOwner = ownerRun ? scenarioByKey(ownerRun.data.scenario_key) : undefined;
  const seed = inp.workspace.seed ?? null;
  if (ownerRun && datasetOwner?.starting.dataset && seed) {
    const truth = new Map(generateDataset(seed, datasetOwner.starting.dataset, ownerRun.data.started_at).personas.map((p) => [p.lead_id, p]));
    integrity.seed_checked = true;
    if (truth.size !== personas.length) integrity.mismatches.push(`expected ${truth.size} fictional contacts, found ${personas.length}`);
    personas = personas.map((p) => {
      const g = truth.get(p.data.lead_id);
      if (!g) { integrity.mismatches.push(`unknown contact ${p.data.lead_id}`); return p; }
      const changed = TRUTH.filter((k) => JSON.stringify(g[k]) !== JSON.stringify(p.data[k]));
      if (changed.length || JSON.stringify(g.aliases) !== JSON.stringify(p.data.aliases)) integrity.mismatches.push(`${p.data.lead_id}: ${[...changed, ...(JSON.stringify(g.aliases) !== JSON.stringify(p.data.aliases) ? ['aliases'] : [])].join(', ')} altered`);
      // the conversation state is the student's own history; the hidden facts come from the server's copy
      return { ...p, data: { ...p.data, true_email: g.true_email, aliases: g.aliases, mailbox: g.mailbox, do_not_contact: g.do_not_contact, icp_fit: g.icp_fit, wrong_contact: g.wrong_contact, issues: g.issues } };
    });
  } else if (datasetOwner?.starting.dataset) integrity.mismatches.push('workspace has no stored seed');

  const byEmail = new Map<string, Rec<Persona>>();
  for (const p of personas) { byEmail.set(p.data.true_email.toLowerCase(), p); for (const a of p.data.aliases ?? []) byEmail.set(a.toLowerCase(), p); }
  const supp = list<Suppression>('suppression')[0]?.data;
  const offset = list<SimClock>('sim_clock')[0]?.data.offset_ms ?? 0;
  const now = new Date(new Date(inp.realNow).getTime() + offset).toISOString();
  const view: View = {
    now, activity: inp.activity, run,
    list: <T,>(k: string) => (k === 'persona' ? personas : list<T>(k)) as Rec<T>[],
    personas, personaFor: (e) => byEmail.get(e.trim().toLowerCase()), suppressed: (e) => isSuppressed(supp, e),
  };
  const result = assessScenario(t, view);
  if (integrity.mismatches.length) {
    result.passed = false;
    result.violations = [...result.violations, `Integrity check failed: the scenario's hidden data was changed (${integrity.mismatches.length} difference${integrity.mismatches.length === 1 ? '' : 's'}).`];
  }
  return { ok: true, scenario_key: t.key, mode: run.data.mode, run_id: run.id, result, integrity, grader: GRADER_VERSION };
}
