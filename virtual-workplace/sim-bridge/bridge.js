/* JOVLIS Lab bridge, part 2: runs after every original workspace module is registered and before JW.boot().
   The original simulation code is used unchanged. This file only connects it to the Lab:
   - access: workplaces and levels come from the learner's Lab subscription (administrators: everything);
   - Coding Hub work belongs to Business Automation & AI, so it is not offered as a sixth workplace;
   - theme follows the Lab (light/dark), with the JOVLIS palette from theme.css;
   - the old GoHighLevel webhook is off; shift reports go to the Lab page instead;
   - Simulation Lab entry opens the workplace preparation flow (Workplace, Industry, Client country, Scenario, Shift,
     Briefing, Clock in), with Resume shift when one is in progress.
   This is user-experience gating. Formal grading stays in the Lab's Assessment Centre (server graded). */
(function (JW) {
  var B = window.__JL || null;
  var U = JW.u;
  var lab = (JW.lab = { bridge: B, ok: !!B, embedded: window.parent !== window, version: 1 });

  /* ---------- never send anything to the old GoHighLevel webhook ---------- */
  JW.sync = { send: function () { return false; }, who: function () { return { email: '', name: '' }; }, on: function () { return false; } };

  /* ---------- post events to the Lab page (same origin only) ---------- */
  lab.post = function (type, data) {
    try { if (lab.embedded) window.parent.postMessage({ source: 'jovlis-sim', type: type, data: data || null }, window.location.origin); } catch (e) { /* ignore */ }
  };

  if (!B) {
    var app = document.getElementById('jw-app');
    if (app) app.innerHTML = '<div class="jl-gate"><img src="../brand/jovlis-logo.webp" alt="JOVLIS" width="120" height="118"><h1>Open the Simulation Lab from your JOVLIS Lab account</h1><p>Sign in at the Lab and choose Simulation Lab. Your subscription decides which workplaces you can use.</p><a class="jw-btn pri" href="../" target="_top">Go to the Lab</a></div>';
    return;
  }

  /* ---------- theme: follow the Lab ---------- */
  function labTheme() {
    try { if (lab.embedded) return window.parent.document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; } catch (e) { /* ignore */ }
    return B.theme === 'dark' ? 'dark' : 'light';
  }
  function syncTheme() { JW.prefs.theme = labTheme(); JW.applyTheme(); }
  try { localStorage.setItem('jw-dark-v1', '1'); } catch (e) { /* ignore */ }
  syncTheme();
  try {
    if (lab.embedded) new MutationObserver(syncTheme).observe(window.parent.document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  } catch (e) { /* ignore */ }

  /* ---------- workplaces: five programmes, JOVLIS names and programme accents ---------- */
  var ACC = { va: 'var(--jl-prog-va)', sales: 'var(--jl-prog-sa)', marketing: 'var(--jl-prog-dm)', crm: 'var(--jl-prog-cr)', automation: 'var(--jl-prog-ai)', coding: 'var(--jl-prog-ai)' };
  var NAME = { va: 'Virtual Assistance', sales: 'Sales & Lead Generation', marketing: 'Digital Marketing', crm: 'CRM & Customer Success', automation: 'Business Automation & AI' };
  JW.TRACKS.forEach(function (t) { if (ACC[t.id]) t.accent = ACC[t.id]; if (NAME[t.id]) t.name = NAME[t.id]; });
  /* Coding sits inside Business Automation & AI: same accent, and its tools are listed with automation */
  var auto = JW.TRACKS.find(function (t) { return t.id === 'automation'; });
  if (auto) { auto.blurb = 'Build the flows, fix the APIs, ship AI agents, and write the code behind them.'; auto.tools = 'Zapier, Make, n8n, APIs, code editor, SQL console'; }
  Object.keys(JW.packs).forEach(function (k) { var p = JW.packs[k]; if (p && p.accent) p.accent = ACC[k] || 'var(--jl-brand)'; });

  /* ---------- people and company colours from the JOVLIS palette (no random violet hues) ---------- */
  var PAL = ['#0054c7', '#0f766e', '#2f7d00', '#b45309', '#0369a1', '#be123c', '#334155', '#7a5600', '#15803d', '#1d4ed8'];
  U.color = function (s) { s = String(s || ''); var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return PAL[Math.abs(h) % PAL.length]; };

  /* ---------- access from the Lab subscription ---------- */
  var COURSES = ['va', 'sales', 'marketing', 'crm', 'automation'];
  var levels = {};
  var courses = [];
  COURSES.forEach(function (c) { var l = +(B.levels && B.levels[c]) || 0; if (B.admin || l > 0) { courses.push(c); levels[c] = B.admin ? 4 : l; } });
  var A = JW.access;
  var state = { demo: !!B.admin, courses: courses, levels: levels, plan: B.plan || (B.admin ? 'admin' : 'custom'), name: B.name || '' };
  A.state = function () { return state; };
  A.reset = function () { return state; };
  A.set = function () { return state; };
  /* Old content levels: 1 easy, 2 medium, 3 hard, 4 AI systems. Lab levels 1-5 map onto them in the Lab page. */
  A.maxLevel = function (course) {
    course = String(course || '').toLowerCase();
    if (course === 'coding') course = 'automation_coding';
    if (course === 'automation_coding') return state.courses.indexOf('automation') >= 0 ? (state.demo ? 4 : state.levels.automation || 1) : 0;
    if (state.courses.indexOf(course) < 0) return 0;
    return state.demo ? 4 : state.levels[course] || 1;
  };
  A.can = function (course, level) { var m = A.maxLevel(course); return m > 0 && (level == null || level <= m); };
  A.allowedCourses = function () { return state.courses.slice(); };
  A.isDemo = function () { return state.demo; };
  A.planFor = function (level) { return level <= 1 ? 'Level 1' : 'Level ' + level; };
  A.hint = function () { return 'Unlocks at a higher academic level of your programme'; };
  A.pricingUrl = B.plansUrl || 'https://jovlis.org/pricing';
  A.learnerName = function () { return state.name; };
  /* The launcher lists JW.TRACKS that pass maxLevel(): Coding Hub is not its own workplace (its work is offered in Automation). */
  JW.TRACKS = JW.TRACKS.filter(function (t) { return t.id !== 'coding'; });

  /* ---------- scenario options: only the learner's level; Coding Hub work offered under Automation ---------- */
  var G = JW.gen;
  var baseOptions = G.options;
  function tplLevel(id) { var t = G.templates().find(function (x) { return x.id === id; }); return t ? A.levelOf(t) : 1; }
  G.options = function (o) {
    o = Object.assign({}, o);
    var cap = Math.min(4, o.maxLevel || A.maxLevel(o.track) || 1);
    o.maxLevel = cap;
    var out = baseOptions(o).filter(function (c) { return tplLevel(c.optionId) <= cap; });
    if (o.track === 'automation' && !o.only && A.maxLevel('coding') > 0) {
      var code = [];
      try { code = baseOptions(Object.assign({}, o, { track: 'coding', seed: ((o.seed | 0) + 7919) || 7919 })).filter(function (c) { return tplLevel(c.optionId) <= cap; }); } catch (e) { code = []; }
      code.slice(0, 2).forEach(function (c) { c.role = c.role ? c.role + ' (coding)' : 'Developer (coding)'; });
      out = out.slice(0, Math.max(4, 6 - Math.min(2, code.length))).concat(code.slice(0, 2));
    }
    var seen = {};
    return out.filter(function (c) { var k = c.optionId || c.id; if (seen[k]) return false; seen[k] = 1; return true; });
  };
  /* Hand-written cases (Local market): hide cases above the learner's level */
  Object.keys(JW.packs).forEach(function (k) {
    var p = JW.packs[k];
    if (!p || !p.industries || k === 'gen') return;
    var cap = A.maxLevel(k);
    p.industries.forEach(function (ind) { if (ind.cases) ind.cases = ind.cases.filter(function (c) { return A.levelOf(c) <= Math.max(1, cap); }); });
  });

  /* ---------- shift lengths: add 15 and 90 minute practice shifts ---------- */
  var L = JW.LENGTHS;
  if (!L.some(function (l) { return l.min === 15; })) L.unshift({ min: 15, label: '15 min', name: 'Practice sprint', speed: 1, desc: 'One or two items land on you. A quick warm-up on one skill.' });
  if (!L.some(function (l) { return l.min === 90; })) L.push({ min: 90, label: '90 min', name: 'Long practice', speed: 2, desc: 'A full queue with a call, a document and one change of plan.' });
  L.sort(function (a, b) { return a.min - b.min; });
  L.forEach(function (l) { if (l.min === 120) l.name = 'Two-hour workplace shift'; if (l.min >= 240) l.name = l.min === 240 ? 'Extended assignment: half day' : 'Extended assignment: full day'; });

  /* ---------- launcher entry ---------- */
  var baseShowLauncher = JW.showLauncher;
  JW.showHub = null; /* Simulation Lab opens the preparation flow, not the old course hub */
  JW.showLauncher = function () { baseShowLauncher(); lab.post('screen', { screen: 'launcher' }); };

  /* ---------- the preparation stepper shows step 7, Clock in (the briefing's Clock in button) ---------- */
  var appEl = document.getElementById('jw-app');
  function addClockStep() {
    var steps = appEl && appEl.querySelector('.lc-steps');
    if (!steps || steps.querySelector('.jl-step7')) return;
    var btns = steps.querySelectorAll(':scope > button');
    var last = btns[btns.length - 1];
    if (!last || !/Briefing/.test(last.textContent)) return;
    var b = document.createElement('button');
    b.className = 'jl-step7';
    b.disabled = true;
    b.setAttribute('aria-label', 'Step ' + (btns.length + 1) + ': Clock in');
    b.innerHTML = '<span class="n">' + (btns.length + 1) + '</span>Clock in';
    last.insertAdjacentElement('afterend', b);
  }
  if (appEl) new MutationObserver(addClockStep).observe(appEl, { childList: true, subtree: true });

  /* ---------- shift lifecycle events to the Lab page ---------- */
  var baseEnter = JW.enterWorkspace;
  JW.enterWorkspace = function (fresh) {
    baseEnter(fresh);
    var f = JW.cur(); var S = JW.S;
    lab.post('screen', { screen: 'ws' });
    lab.post('shift:start', { fresh: !!fresh, title: f && f.case.title, company: f && f.case.company && f.case.company.name, track: f && (f.case.track || S.packId), lengthMin: S && S.lengthMin, mode: S && S.guideLevel });
  };
  var baseLeave = JW.leaveWorkspace;
  JW.leaveWorkspace = function (a) { baseLeave(a); lab.post('screen', { screen: 'launcher' }); };
  var basePush = JW.session.pushHistory;
  JW.session.pushHistory = function (r) {
    var out = basePush.apply(JW.session, arguments);
    try {
      var S = JW.S; var f = JW.cur(); var rep = S && S.report;
      lab.post('shift:report', {
        letter: r.letter, overall: r.overall, title: r.title, company: r.company, length: r.length, at: r.at,
        track: f && (f.case.track || S.packId), caseId: S && S.caseId, industryId: S && S.industryId, country: S && S.country, lengthMin: S && S.lengthMin, mode: S && S.guideLevel,
        categories: rep && rep.cats ? Object.keys(rep.cats).map(function (k) { return { id: k, label: rep.cats[k].label, score: rep.cats[k].score }; }) : [],
        deliverables: S ? S.deliverables.length : 0,
      });
    } catch (e) { /* ignore */ }
    return out;
  };
  void U;
})(window.JW);
