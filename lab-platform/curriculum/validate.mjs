#!/usr/bin/env node
/**
 * JOVLIS curriculum validator and normaliser.
 *
 * Usage: node validate.mjs <input-dir> <output-dir>
 * Reads the five programme mapping files + JOVLIS_Master_Registry.json, normalises
 * their differing shapes into one lesson record, checks structure and rules, and writes
 *   normalised.json  (only when there are no errors)
 *   report.json      (always)
 * Nothing is imported here: the import is a separate, reviewed step into a DRAFT version.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

export const PROGRAMMES = [
  { file: 'JOVLIS_VA_Curriculum_Mapping.json', key: 'virtual_assistance', code: 'VA', slug: 'virtual-assistance', name: 'Virtual Assistance' },
  { file: 'JOVLIS_Sales_Curriculum_Mapping.json', key: 'sales_lead_generation', code: 'SA', slug: 'sales-lead-generation', name: 'Sales & Lead Generation' },
  { file: 'JOVLIS_Digital_Marketing_Curriculum_Mapping.json', key: 'digital_marketing', code: 'DM', slug: 'digital-marketing', name: 'Digital Marketing' },
  { file: 'JOVLIS_CRM_Curriculum_Mapping.json', key: 'crm_operations', code: 'CR', slug: 'crm-operations', name: 'CRM & Customer Success' },
  { file: 'JOVLIS_Automation_AI_Curriculum_Mapping.json', key: 'business_automation_ai', code: 'AI', slug: 'automation-ai', name: 'Business Automation & AI' },
];
export const LEVELS = [
  { level: 1, name: 'Beginner', plan: 'Starter' },
  { level: 2, name: 'Intermediate', plan: 'Professional' },
  { level: 3, name: 'Professional', plan: 'Advanced' },
  { level: 4, name: 'Specialist', plan: 'Expert' },
  { level: 5, name: 'Master Practitioner', plan: 'Mastery' },
];

/** Source files spell some applications differently; map them to one registry key. */
export const APP_ALIASES = {
  'social studio': 'social', 'creative studio': 'creative', 'email marketing': 'email_marketing',
  'ai studio': 'ai_studio', ai: 'ai_studio', 'professional network': 'prospect', website: 'website_builder',
  tag_manager: 'tag_manager', documents: 'documents', automation: 'automation',
};
export const canonicalApp = (a) => {
  if (!a) return null;
  const k = String(a).trim().toLowerCase();
  return APP_ALIASES[k] ?? k.replace(/\s+/g, '_');
};

const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? null : String(v));
const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Turn one lesson object, in any of the five files' shapes, into the common record. */
export function normaliseLesson(raw, prog) {
  const id = str(raw.lesson_id);
  const m = /-m(\d+)-l(\d+)$/.exec(id || '');
  const moduleNo = Number(raw.module ?? raw.module_number ?? (m ? m[1] : NaN));
  const position = Number(raw.lesson ?? (m ? m[2] : NaN));
  const assignment = typeof raw.assignment === 'object' && raw.assignment !== null ? raw.assignment : null;
  return {
    lesson_id: id,
    programme: prog.key,
    programme_code: prog.code,
    level: Number(raw.level),
    module: moduleNo,
    position,
    title: str(raw.title ?? raw.lesson_title),
    application: canonicalApp(raw.application),
    application_source: str(raw.application),
    permissions: arr(raw.permissions ?? raw.permission_keys).map(String),
    prerequisites: arr(raw.prerequisites).map(String),
    bridge_prerequisites: arr(raw.bridge_prerequisites).map((b) => (typeof b === 'string' ? b : b?.id)).filter(Boolean),
    unlock_condition: str(raw.unlock_condition),
    required_plan: str(raw.subscription ?? raw.required_subscription),
    scenario_id: str(raw.scenario_id),
    assignment_id: str(raw.assignment_id),
    task: str(assignment ? assignment.instructions : raw.task ?? raw.assignment),
    expected_evidence: str(assignment ? assignment.expected_evidence : raw.acceptance_criteria ?? raw.expected_result),
    rubric: assignment?.rubric ?? raw.assessment_rubric ?? (typeof raw.assessment === 'object' ? raw.assessment : null),
    assessment_note: typeof raw.assessment === 'string' ? raw.assessment : null,
    source_status: str(raw.mapping_status ?? raw.status ?? raw.implementation_status),
    sandbox_only: raw.sandbox_only ?? true,
    recommended_core_minutes: Number(raw.recommended_core_minutes ?? NaN),
    practice_attempts: str(raw.practice_attempts),
    permission_review_required: raw.permission_review_required !== false,
  };
}

/** Detect a cycle in the prerequisite graph; returns one cycle path or null. */
export function findCycle(lessons) {
  const byId = new Map(lessons.map((l) => [l.lesson_id, l]));
  const state = new Map();
  const stack = [];
  const visit = (id) => {
    state.set(id, 1); stack.push(id);
    for (const p of byId.get(id)?.prerequisites ?? []) {
      if (!byId.has(p)) continue;
      if (state.get(p) === 1) return [...stack.slice(stack.indexOf(p)), p];
      if (!state.get(p)) { const c = visit(p); if (c) return c; }
    }
    state.set(id, 2); stack.pop();
    return null;
  };
  for (const l of lessons) if (!state.get(l.lesson_id)) { const c = visit(l.lesson_id); if (c) return c; }
  return null;
}

export function validate(files) {
  const errors = [];
  const warnings = [];
  const err = (code, msg, ref) => errors.push({ code, msg, ref });
  const warn = (code, msg, ref) => warnings.push({ code, msg, ref });
  const lessons = [];
  const programmes = [];

  const master = files['JOVLIS_Master_Registry.json'];
  if (!master) err('missing_file', 'JOVLIS_Master_Registry.json not provided');
  else {
    if (master.policy?.lab_fee !== 0) err('lab_fee', 'Master policy lab_fee must be 0');
    if (master.policy?.external_actions !== false) err('external_actions', 'Master policy must forbid external actions');
    if (master.policy?.practice_attempts !== 'unlimited') err('practice_attempts', 'Master policy must allow unlimited practice');
  }

  for (const prog of PROGRAMMES) {
    const f = files[prog.file];
    if (!f) { err('missing_file', `${prog.file} not provided`); continue; }
    if (f.programme && f.programme !== prog.key) err('programme_key', `${prog.file} says programme "${f.programme}", expected "${prog.key}"`);
    if (f.lab_fee !== undefined && f.lab_fee !== 0) err('lab_fee', `${prog.file} lab_fee must be 0`);
    const raw = Array.isArray(f.lessons) ? f.lessons : [];
    const ls = raw.map((r) => normaliseLesson(r, prog));
    if (ls.length !== 125) err('lesson_count', `${prog.code}: ${ls.length} lessons, expected 125`);

    const seenPos = new Set();
    for (const l of ls) {
      const ref = l.lesson_id ?? `${prog.code}#?`;
      if (!l.lesson_id || !new RegExp(`^${prog.slug}-m\\d+-l\\d+$`).test(l.lesson_id)) err('lesson_id_format', `Lesson id "${l.lesson_id}" does not match ${prog.slug}-m<module>-l<lesson>`, ref);
      if (!(l.module >= 1 && l.module <= 25)) err('module_range', `Module ${l.module} out of 1..25`, ref);
      if (!(l.position >= 1 && l.position <= 5)) err('position_range', `Lesson position ${l.position} out of 1..5`, ref);
      if (l.level !== Math.ceil(l.module / 5)) err('level_mismatch', `Level ${l.level} does not match module ${l.module} (expected ${Math.ceil(l.module / 5)})`, ref);
      const key = `${l.module}-${l.position}`;
      if (seenPos.has(key)) err('duplicate_position', `Module ${l.module} lesson ${l.position} appears twice`, ref);
      seenPos.add(key);
      if (!l.title) err('missing_title', 'Lesson has no title', ref);
      if (!l.application) err('missing_application', 'Lesson has no application', ref);
      if (!l.permissions.length) err('missing_permissions', 'Lesson grants no permission key', ref);
      if (l.practice_attempts && l.practice_attempts !== 'unlimited') err('practice_attempts', `practice_attempts is "${l.practice_attempts}"`, ref);
      if (l.sandbox_only === false) err('sandbox_only', 'Lesson is not sandbox-only', ref);
      if (l.application_source && l.application_source.toLowerCase() !== l.application) warn('application_alias', `Application "${l.application_source}" stored as "${l.application}"`, ref);
      if (!l.task) warn('missing_task', 'Lesson has no assignment or task text', ref);
      if (l.required_plan) {
        const exp = LEVELS.find((x) => x.level === l.level)?.plan;
        if (exp && l.required_plan.toLowerCase() !== exp.toLowerCase()) warn('plan_level', `Required plan "${l.required_plan}" differs from the level's plan "${exp}"`, ref);
      }
    }
    for (let mod = 1; mod <= 25; mod++) for (let p = 1; p <= 5; p++) if (!seenPos.has(`${mod}-${p}`)) err('missing_lesson', `${prog.code}: module ${mod} lesson ${p} missing`);

    // Master registry cross-check
    const mp = master?.programmes?.find((x) => x.programme === prog.key);
    if (master && !mp) err('master_programme', `${prog.key} not in master registry`);
    if (mp) {
      const mIds = new Map((mp.core_lessons ?? []).map((c) => [c.lesson_id, c]));
      for (const l of ls) {
        const c = mIds.get(l.lesson_id);
        if (!c) { err('master_missing_lesson', 'Lesson not in master registry', l.lesson_id); continue; }
        if (Number(c.level) !== l.level) err('master_level', `Master level ${c.level} vs mapping level ${l.level}`, l.lesson_id);
        if (str(c.title) !== l.title) warn('master_title', `Title differs from master registry ("${str(c.title)}")`, l.lesson_id);
      }
      for (const id of mIds.keys()) if (!ls.some((l) => l.lesson_id === id)) err('mapping_missing_lesson', 'Master registry lesson missing from mapping file', id);
      programmes.push({
        ...prog,
        levels: (mp.levels ?? []).map((lv) => ({
          level: lv.level, name: lv.name, plan: lv.package ?? lv.subscription, hours: lv.hours,
          time_percent: lv.time_percent, grade_percent: lv.grade_percent, pass_percent: lv.pass_percent,
          project: lv.project, survey_items: lv.survey_items, diagnostic: lv.diagnostic,
          module_assessment: lv.module_assessment, progression: lv.progression,
        })),
        bridge_workshops: (mp.bridge_workshops ?? []).map((b) => ({ id: b.id, title: b.title, level: b.level, before_lesson: b.before_lesson, permission: b.permission, task: b.task, expected_result: b.expected_result, source: b.source })),
      });
      for (const lv of mp.levels ?? []) {
        const tp = lv.time_percent ?? {};
        const sum = ['theory', 'guided', 'simulation', 'project'].reduce((a, k) => a + Number(tp[k] ?? 0), 0);
        if (sum !== 100) err('time_percent_sum', `${prog.code} level ${lv.level} time split sums to ${sum}`);
        const exp = LEVELS.find((x) => x.level === lv.level);
        if (!exp || lv.name !== exp.name) err('level_name', `${prog.code} level ${lv.level} named "${lv.name}"`);
      }
      for (const b of mp.bridge_workshops ?? []) if (!ls.some((l) => l.lesson_id === b.before_lesson)) err('bridge_target', `Bridge workshop points at unknown lesson ${b.before_lesson}`, b.id);
    }
    lessons.push(...ls);
  }

  // Global checks
  const ids = new Map();
  for (const l of lessons) { if (ids.has(l.lesson_id)) err('duplicate_id', 'Lesson id used twice', l.lesson_id); ids.set(l.lesson_id, l); }
  const position = (l) => l.module * 10 + l.position;
  for (const l of lessons) for (const p of l.prerequisites) {
    const t = ids.get(p);
    if (!t) err('unknown_prerequisite', `Prerequisite ${p} does not exist`, l.lesson_id);
    else if (t.programme === l.programme && position(t) >= position(l)) warn('forward_prerequisite', `Prerequisite ${p} comes at or after this lesson`, l.lesson_id);
  }
  const cycle = findCycle(lessons);
  if (cycle) err('prerequisite_cycle', `Cycle: ${cycle.join(' -> ')}`);
  const review = lessons.filter((l) => l.permission_review_required).length;
  if (review) warn('permission_review_required', `${review} of ${lessons.length} lessons are flagged permission_review_required; the version must stay draft until reviewed`);

  return { errors, warnings, lessons, programmes };
}

function summarise(r) {
  const by = (xs) => Object.entries(xs.reduce((a, x) => ((a[x.code] = (a[x.code] || 0) + 1), a), {})).map(([code, n]) => ({ code, n }));
  const apps = {};
  for (const l of r.lessons) apps[l.application] = (apps[l.application] || 0) + 1;
  return { lessons: r.lessons.length, programmes: r.programmes.length, errors: by(r.errors), warnings: by(r.warnings), applications: apps };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [inDir, outDir] = process.argv.slice(2);
  if (!inDir || !outDir) { console.error('usage: node validate.mjs <input-dir> <output-dir>'); process.exit(2); }
  const names = [...PROGRAMMES.map((p) => p.file), 'JOVLIS_Master_Registry.json'];
  const files = {};
  const hashes = {};
  for (const n of names) {
    const p = join(inDir, n);
    if (!existsSync(p)) continue;
    const buf = readFileSync(p);
    hashes[n] = createHash('sha256').update(buf).digest('hex');
    try { files[n] = JSON.parse(buf.toString('utf8')); } catch (e) { files[n] = null; console.error(`${n}: invalid JSON: ${e.message}`); }
  }
  const r = validate(files);
  const bundleHash = createHash('sha256').update(Object.keys(hashes).sort().map((k) => k + hashes[k]).join('|')).digest('hex');
  mkdirSync(outDir, { recursive: true });
  const report = { generated_at: new Date().toISOString(), source_version: files['JOVLIS_Master_Registry.json']?.version ?? null, bundle_sha256: bundleHash, file_sha256: hashes, summary: summarise(r), errors: r.errors, warnings: r.warnings };
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  if (!r.errors.length) writeFileSync(join(outDir, 'normalised.json'), JSON.stringify({ source_version: report.source_version, bundle_sha256: bundleHash, programmes: r.programmes, lessons: r.lessons }));
  console.log(JSON.stringify(report.summary, null, 2));
  process.exit(r.errors.length ? 1 : 0);
}
