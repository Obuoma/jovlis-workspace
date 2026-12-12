// lab-grade (dev). The only way a formal (Assessment-mode) simulation result is recorded.
// - Requires the student's Supabase access token; the user is verified server-side.
// - Reads the student's saved records for the workspace itself (lab_grade_load). Nothing the browser
//   says about the score is trusted; the browser's own score is stored only for comparison.
// - Grades with the same grading code the Lab uses for practice feedback (grader.js is generated from
//   virtual-workplace/src/sim/grade.ts by `npm run build:grader`), after regenerating the scenario's
//   hidden data from the seed the server stored when the workspace was created.
// - Records the result as graded_by = 'server' (lab_grade_record) and locks an assessment workspace.
// Competencies and certificates are not awarded here. See lab.formal_results.
// grader.js is committed next to this file. Deploys import that exact committed file, pinned to its
// commit, so the deployed grader is always one that is in the repository history. After changing the
// grading code: npm run build:grader, commit, push, then update the commit below and redeploy.
import { gradeWorkspace } from "https://cdn.jsdelivr.net/gh/Obuoma/jovlis-workspace@78ab5d85b265173760c78009f5770e4e361938ef/lab-platform/supabase/functions/lab-grade/grader.js";
import { createClient } from "jsr:@supabase/supabase-js@2";

// self-contained (no ../_shared import) so the function deploys as a single file
function serviceClient() {
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("missing function environment");
  return createClient(url, key, { auth: { persistSession: false } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cors(req: Request): Record<string, string> {
  const allowed = (Deno.env.get("LAB_ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin") ?? "";
  const allow = allowed.length === 0 ? "*" : allowed.includes(origin) ? origin : "null";
  return { "access-control-allow-origin": allow, "access-control-allow-headers": "authorization, apikey, content-type", "vary": "origin" };
}

Deno.serve(async (req) => {
  const c = cors(req);
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...c, "content-type": "application/json", "cache-control": "no-store" } });
  const fail = (reason: string, message: string, status = 200) => reply({ ok: false, error: { reason, message } }, status);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...c, "access-control-allow-methods": "POST" } });
  if (req.method !== "POST") return fail("method_not_allowed", "Use POST.", 405);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return fail("not_signed_in", "Sign in first.", 401);
  const admin = serviceClient();
  const { data: who, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !who?.user) return fail("not_signed_in", "Your session has expired. Sign in again; your saved work is safe.", 401);

  let body: { workspace_id?: string | null; run_id?: string | null; client_score?: number | null };
  try { body = await req.json(); } catch { return fail("bad_request", "The request could not be read.", 400); }
  const ws = body.workspace_id ?? null;
  const runId = body.run_id ?? null;
  if ((ws !== null && !UUID.test(ws)) || (runId !== null && !UUID.test(runId))) return fail("bad_request", "The request could not be read.", 400);

  const { data: loaded, error: loadErr } = await admin.rpc("lab_grade_load", { p_user: who.user.id, p_workspace: ws });
  if (loadErr) return fail("server", "The grader could not read your work. Try again.", 500);
  if (!loaded?.ok) return reply(loaded);
  if (loaded.workspace.locked) return fail("workspace_locked", "This assessment has already been submitted.");

  const graded = gradeWorkspace({ records: loaded.records, activity: loaded.activity, workspace: loaded.workspace, realNow: loaded.now, runId });
  if (!graded.ok || !graded.result) return fail(graded.error ?? "grading_failed", "There is no scenario to grade in this workspace.");
  const r = graded.result;
  const clientScore = Number.isInteger(body.client_score) ? body.client_score : null;
  const breakdown = {
    categories: r.categories.map((k) => ({ key: k.key, score: k.score, weight: k.weight, applicable: k.applicable !== false })),
    violations: r.violations,
    failed_checks: r.categories.flatMap((k) => k.checks.filter((x) => !x.passed && !x.na).map((x) => x.label)),
  };
  const { data: rec, error: recErr } = await admin.rpc("lab_grade_record", {
    p_user: who.user.id, p_workspace: ws, p_scenario: graded.scenario_key, p_mode: graded.mode, p_run: UUID.test(graded.run_id ?? "") ? graded.run_id : null,
    p_score: r.score, p_passed: r.passed, p_remediation: r.remediation, p_breakdown: breakdown,
    p_client_score: clientScore, p_grader: graded.grader, p_integrity: graded.integrity,
  });
  if (recErr) return fail("server", "The result could not be recorded. Try again.", 500);
  if (!rec?.ok) return reply(rec);
  return reply({
    ok: true, assessment_id: rec.assessment_id, locked: rec.locked, graded_by: "server", grader: graded.grader,
    score: r.score, passed: r.passed && graded.integrity.mismatches.length === 0, remediation: r.remediation,
    integrity_ok: graded.integrity.mismatches.length === 0, client_score: clientScore,
  });
});
