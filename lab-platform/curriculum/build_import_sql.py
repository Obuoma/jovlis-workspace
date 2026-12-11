"""Build compact SQL that imports the validated curriculum STRUCTURE into the dev registry.

Reads normalised.json (written by validate.mjs; private, never committed) and writes SQL chunks
to an output folder outside the repo. Only structure is imported here (ids, titles, apps,
permissions, prerequisites, learning model, bridge workshops). Lesson task/rubric text stays in
project storage until a direct import path is available.

Usage: python3 -I build_import_sql.py <normalised.json> <out_dir>
"""
import json, sys, os

src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
os.makedirs(out, exist_ok=True)

def q(s):
    return "'" + str(s).replace("'", "''") + "'"

GROUPS = {
  'communication': ['mail','meetings','voice','connect','calendar','booking'],
  'crm_sales': ['crm','prospect','enrich','verify','outreach','helpdesk'],
  'marketing': ['ads','social','seo','email_marketing','funnel','website_builder','creative','pixel','tag_manager','forms','commerce'],
  'data': ['analytics','sheets','database_studio','research','finance'],
  'automation_ai': ['ai_studio','agent_studio','automation','automate','flow','api_console','developer_studio'],
  'workplace': ['workspace','projects','documents','drive'],
}
grp = {a: g for g, apps in GROUPS.items() for a in apps}
apps = sorted({l['application'] for l in d['lessons']})
missing = [a for a in apps if a not in grp]
assert not missing, missing
NAMES = {'ai_studio':'AI Studio','agent_studio':'Agent Studio','api_console':'API Console','crm':'CRM','seo':'SEO',
         'email_marketing':'Email Marketing','website_builder':'Website Builder','tag_manager':'Tag Manager',
         'database_studio':'Database Studio','developer_studio':'Developer Studio'}
name = lambda a: NAMES.get(a, a.replace('_', ' ').title())

# features: permission -> application of the first lesson that grants it
feat = {}
for l in d['lessons']:
    for p in l['permissions']:
        feat.setdefault(p, l['application'])
for p in d['programmes']:
    for b in p['bridge_workshops']:
        if b.get('permission'):
            pref = b['permission'].split('.')[0]
            feat.setdefault(b['permission'], pref if pref in grp else None)

setup = []
setup.append("insert into lab_registry.applications (key, name, app_group, build_status, phase) values\n" +
  ",\n".join(f"({q(a)},{q(name(a))},{q(grp[a])},{q('in_development' if a=='crm' else 'planned')},{1 if a=='crm' else 'null'})" for a in apps) +
  "\non conflict (key) do nothing;")
by_app = {}
for k, v in sorted(feat.items()):
    by_app.setdefault(v or '', []).append(k)
setup.append("insert into lab_registry.features (key, application_key) select k, nullif(a.key, '') from jsonb_each(" +
  q(json.dumps(by_app, separators=(',', ':'))) + "::jsonb) a, jsonb_array_elements_text(a.value) k on conflict (key) do nothing;")
setup.append(f"insert into lab_registry.curriculum_versions (label, source_version, bundle_sha256, state, notes) values "
  f"({q('Curriculum ' + d['source_version'] + ' (imported draft)')},{q(d['source_version'])},{q(d['bundle_sha256'])},'draft',"
  f"{q('Structure import from the six validated JSON files. Every lesson is flagged permission_review_required; must not be published until reviewed.')}) on conflict (bundle_sha256) do nothing;")
V = f"(select id from lab_registry.curriculum_versions where bundle_sha256 = {q(d['bundle_sha256'])})"
lm = []
shared = {}
for p in d['programmes']:
    for lv in p['levels']:
        for k in ('survey_items', 'diagnostic', 'module_assessment', 'progression'):
            shared.setdefault(k, set()).add(json.dumps(lv.get(k)))
assert all(len(v) == 1 for v in shared.values()), 'level texts differ; extend the generator'
C = {k: json.loads(next(iter(v))) for k, v in shared.items()}
for p in d['programmes']:
    for lv in p['levels']:
        t = lv['time_percent']
        lm.append([p['code'], lv['level'], lv['hours'], t['theory'], t['guided'], t['simulation'], t['project'], lv.get('pass_percent'), lv.get('grade_percent'), lv.get('project')])
setup.append("insert into lab_registry.learning_models select " + V + ", x->>0, (x->>1)::int, (x->>2)::int, (x->>3)::int, (x->>4)::int, (x->>5)::int, (x->>6)::int, (x->>7)::int, x->8, x->>9, c->>'diagnostic', c->>'module_assessment', c->>'progression', c->'survey_items' from jsonb_array_elements(" +
  q(json.dumps(lm, separators=(',', ':'))) + "::jsonb) x, (select " + q(json.dumps(C, separators=(',', ':'))) + "::jsonb c) cc on conflict do nothing;")
open(os.path.join(out, '01_setup.sql'), 'w').write("\n".join(setup))

for p in d['programmes']:
    slug = p['slug'] + '-'
    L = [l for l in d['lessons'] if l['programme_code'] == p['code']]
    def short(i): return i[len(slug):] if i.startswith(slug) else '!' + i
    rows = []
    for i, l in enumerate(L):
        pre = l['prerequisites']
        pre_c = 1 if (i and pre == [L[i-1]['lesson_id']]) else [short(x) for x in pre]
        # [id, title, app, permissions, prerequisites (1 = previous lesson), minutes, source_status]
        rows.append([short(l['lesson_id']), l['title'], l['application'], l['permissions'], pre_c, l.get('recommended_core_minutes'), l.get('source_status')])
    br = [[b['id'], b['level'], b['before_lesson'], b.get('permission'), b['title']] for b in p['bridge_workshops']]
    V = f"(select id from lab_registry.curriculum_versions where bundle_sha256 = {q(d['bundle_sha256'])})"
    lid = f"(case when left(x->>0,1) = '!' then substr(x->>0,2) else {q(slug)} || (x->>0) end)"
    ROWS = q(json.dumps(rows, separators=(',', ':'), ensure_ascii=False))
    BR = q(json.dumps(br, separators=(',', ':'), ensure_ascii=False))
    s = "create temp table t as select x, n from jsonb_array_elements(@@ROWS@@::jsonb) with ordinality a(x, n);\n"
    s += f"""insert into lab_registry.lessons (version_id, lesson_id, programme_code, level, module_no, position, title, application_key, recommended_minutes, source_status, permission_review_required)
select {V}, {lid}, {q(p['code'])}, ((n-1)/25)+1, ((n-1)/5)+1, ((n-1)%5)+1, x->>1, x->>2, (x->>5)::int, x->>6, true from t on conflict do nothing;
insert into lab_registry.lesson_permissions select {V}, {lid}, f from t, jsonb_array_elements_text(x->3) f on conflict do nothing;
insert into lab_registry.lesson_prerequisites select {V}, {lid}, (select {lid.replace('x->>0','y.x->>0')} from t y where y.n = t.n - 1) from t where x->4 = '1'::jsonb on conflict do nothing;
insert into lab_registry.lesson_prerequisites select {V}, {lid}, (case when left(r,1) = '!' then substr(r,2) else {q(slug)} || r end) from t, jsonb_array_elements_text(case when jsonb_typeof(x->4) = 'array' then x->4 else '[]' end) r on conflict do nothing;
insert into lab_registry.bridge_workshops (version_id, id, programme_code, level, before_lesson, feature_key, title) select {V}, x->>0, {q(p['code'])}, (x->>1)::int, x->>2, x->>3, x->>4 from jsonb_array_elements(@@BR@@::jsonb) x on conflict do nothing;
select count(*) from lab_registry.lessons where version_id = """ + V + f" and programme_code = {q(p['code'])};\n"
    import re
    s = re.sub(r'\bt\b(?=[ ,.;\n)]|$)', 't_' + p['code'].lower(), s)
    s = s.replace('@@ROWS@@', ROWS).replace('@@BR@@', BR)
    open(os.path.join(out, f"02_lessons_{p['code']}.sql"), 'w').write(s)
print('ok')
