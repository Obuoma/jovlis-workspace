import { describe, expect, it } from 'vitest';
import original from '../../../index.html?raw';
import css from '../../sim-bridge/theme.css?raw';
import head from '../../sim-bridge/head.js?raw';
import bridge from '../../sim-bridge/bridge.js?raw';
// @ts-expect-error plain ESM build script without types
import { transform } from '../../scripts/build-original-sim.mjs';
import { buildSimBridge, simLevel } from '../simlab/OriginalSimulation';
import type { LabPreview } from '../simlab/SimLabApp';
import type { Dashboard } from '../lab/api';

const parts = { css, head, bridge };

describe('original simulation build', () => {
  const page: string = transform(original, parts);
  it('keeps the original code and adds the Lab bridge, theme and gated boot', () => {
    expect(page.length).toBeGreaterThan(original.length);
    expect(page).toContain('JW.startShift=function');
    expect(page).toContain('Tools on your desk');
    expect(page).toContain('id="jovlis-lab-theme"');
    expect(page).toContain('/* ---- JOVLIS Lab bridge ---- */');
    expect(page).toContain('if(JW.lab&&JW.lab.ok)JW.boot&&JW.boot();');
    expect(page).not.toMatch(/\nJW\.boot&&JW\.boot\(\);\n<\/script>/);
  });
  it('drops external fonts and the old title, and keys shift storage per learner', () => {
    expect(page).not.toContain('fonts.googleapis.com');
    expect(page).toContain('<title>JOVLIS Simulation Lab</title>');
    expect(page).toContain("SK=(window.JW_KEY_PREFIX||'')+'jw-session-v1'");
  });
  it('fails loudly when the original changes shape', () => {
    expect(() => transform(original.replace('JW.boot&&JW.boot();\n</script>', 'boot()</script>'), parts)).toThrow(/boot call/);
  });
  it('theme has no purple/indigo chrome values', () => {
    expect(parts.css).not.toMatch(/#4f46e5|#7c3aed|#8b5cf6|#1a1450|#14103a/i);
    expect(parts.css).toContain('#0054c7');
  });
});

const view = (p: Partial<LabPreview>): LabPreview => ({ mode: 'student', plan: 'starter', programmes: ['CR'], programme: 'CR', level: 1, ...p });
const dash = (ents: [string, number][]): Dashboard => ({ entitlements: ents.map(([programme, max_level]) => ({ programme, name: programme, max_level, level_name: '', source: 'test' })), subscription: { plan: 'expert', plan_name: 'Expert', status: 'active', interval: 'month', period_end: '' } } as unknown as Dashboard);

describe('simulation access bridge', () => {
  it('maps Lab levels onto the original content levels', () => {
    expect(simLevel('va', 0)).toBe(0);
    expect(simLevel('va', 1)).toBe(1);
    expect(simLevel('va', 5)).toBe(3);
    expect(simLevel('automation', 4)).toBe(4);
    expect(simLevel('automation', 5)).toBe(4);
  });
  it('gives an administrator in the admin view everything', () => {
    const b = buildSimBridge({ view: view({ mode: 'admin' }), dash: null, isAdmin: true, userKey: 'u', theme: 'light' });
    expect(b.admin).toBe(true);
    expect(Object.keys(b.levels).sort()).toEqual(['automation', 'crm', 'marketing', 'sales', 'va']);
  });
  it('gives a student only their entitled programmes, from the server', () => {
    const b = buildSimBridge({ view: view({}), dash: dash([['CR', 2], ['AI', 4]]), isAdmin: false, userKey: 'u', theme: 'dark' });
    expect(b.admin).toBe(false);
    expect(b.levels).toEqual({ crm: 2, automation: 4 });
    expect(b.levels).not.toHaveProperty('coding');
  });
  it('a student with no entitlement gets no workplaces', () => {
    const b = buildSimBridge({ view: view({ mode: 'admin' }), dash: dash([]), isAdmin: false, userKey: 'u', theme: 'light' });
    expect(b.admin).toBe(false);
    expect(b.levels).toEqual({});
  });
  it('an administrator previewing a package sees that package at the chosen level', () => {
    const b = buildSimBridge({ view: view({ plan: 'professional', programmes: ['SA'], programme: 'SA', level: 1 }), dash: null, isAdmin: true, userKey: 'u', theme: 'light' });
    expect(b.admin).toBe(false);
    expect(b.levels).toEqual({ sales: 1 });
  });
});
