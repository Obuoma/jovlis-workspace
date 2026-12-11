#!/usr/bin/env python3
"""Builds src/demo/curriculum.local.json for PRIVATE previews from the curriculum bundle in project files.
The output is git-ignored: curriculum content never enters this public repository. Without it the
preview falls back to generic placeholder titles. Usage: python3 scripts/build-demo-curriculum.py <normalised.json>"""
import json, sys, os
src = sys.argv[1] if len(sys.argv) > 1 else '/mnt/project-files/jovlis/curriculum/normalised.json'
d = json.load(open(src))
out = {'source_version': d.get('source_version'), 'programmes': [], 'lessons': []}
for p in d['programmes']:
    out['programmes'].append({'code': p['code'], 'name': p['name'], 'levels': [
        {'level': l['level'], 'name': l['name'], 'hours': l.get('hours'), 'project': l.get('project')} for l in p['levels']]})
for l in d['lessons']:
    out['lessons'].append({'id': l['lesson_id'], 'p': l['programme_code'], 'lv': l['level'], 'm': l['module'], 'n': l['position'],
                           't': l['title'], 'min': l.get('recommended_core_minutes'), 'app': l.get('application'), 'pre': l.get('prerequisites') or []})
dst = os.path.join(os.path.dirname(__file__), '..', 'src', 'demo', 'curriculum.local.json')
json.dump(out, open(dst, 'w'), separators=(',', ':'))
print(len(out['lessons']), 'lessons ->', os.path.normpath(dst))
