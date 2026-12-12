import { describe, expect, it } from 'vitest';
import { scanText, scanData, explain } from '../safety/guard';
import { approvedInstance, importFingerprint } from '../safety/dataset';
import { generateDataset } from '../sim/world';
import { buildSeed } from '../workplace/seed';
import { SCENARIOS } from '../sim/scenarios';

const allow = (seed: string) => { const a = approvedInstance('sa.outbound_campaign', seed)!; return { phoneKeys: new Set(a.phone_keys) }; };

describe('approved-data guard', () => {
  it.each([
    ['plain personal email', 'reach me at john.doe99@gmail.com', 'email'],
    ['spelled email', 'john dot doe at gmail dot com', 'email'],
    ['bracketed email', 'johndoe [at] yahoo [dot] co [dot] uk', 'email'],
    ['phone', 'call me on +234 803 555 1234', 'phone'],
    ['local phone', 'my number is 08035551234', 'phone'],
    ['spelled phone', 'text zero eight zero three five five five one two three four', 'phone'],
    ['letter o phone', 'whatsapp 08o3 555 1234', 'phone'],
    ['whatsapp link', 'join https://wa.me/2348035551234', 'social'],
    ['instagram handle', 'my insta is @jdoe_official', 'social'],
    ['telegram colon', 'telegram: jdoe_99', 'social'],
    ['api key', 'use sk_live_51HxYzAbCdEf123456', 'credential'],
    ['old sandbox key', 'credential sk_test_lumen_crm_2026', 'credential'],
    ['password', 'login password: Hunter2024!', 'credential'],
    ['jwt', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U', 'credential'],
  ])('blocks %s', (_n, text, kind) => {
    const r = scanText(text);
    expect(r.blocked).toBe(true);
    expect(r.findings.map((f) => f.kind)).toContain(kind);
    expect(r.redacted).not.toMatch(/gmail\.com|5551234|jdoe|sk_live|Hunter2024/);
  });

  it.each([
    'Email folake.adebayo@lumenstack.example by Friday',
    'Call Daniel on +44 20 0000 0101',
    'Meeting at 10:30 on 2026-12-12, 153 rows imported, 145 after merge',
    'Rows 1 2 3 4 5 6 7 8 9 10',
    'Look at the data dot by dot before you import',
    '@Folake can you review the segment?',
    'Gmail and Yahoo bulk sender rules require one-click unsubscribe',
    'Use the credential vault://lumenstack/crm-webhooks for the webhook',
    'Invoice 2026-000123 for 1,500,000 NGN',
  ])('allows ordinary workplace text: %s', (t) => { expect(scanText(t).blocked).toBe(false); });

  it('accepts every phone and email of the approved dataset and nothing else', () => {
    for (const seed of ['LJNW-7GEG', 'G78V-E4GV', 'TEST-0001']) {
      const d = generateDataset(seed, 150);
      expect(scanText(d.csv, allow(seed)).findings).toEqual([]);
      expect(scanText(d.suppressionCsv, allow(seed)).blocked).toBe(false);
      // the same CSV under another seed's approval is not approved
      expect(scanText(d.csv, allow(seed === 'TEST-0001' ? 'OTHER-SEED' : 'TEST-0001')).blocked).toBe(true);
    }
  });

  it('raises no false positive on the synthetic company seed or scenario briefs', () => {
    expect(scanData(buildSeed().map((s) => s.data)).findings).toEqual([]);
    expect(scanData(SCENARIOS).findings).toEqual([]);
  });

  it('explains the block without repeating the data', () => {
    const r = scanText('my gmail is jane.doe@gmail.com');
    expect(explain(r.findings)).toMatch(/approved fictional business data/);
    expect(explain(r.findings)).not.toMatch(/jane/);
  });

  it('fingerprints imports independently of order and phone format', async () => {
    const a = await importFingerprint(['B@x.example', 'a@x.example'], ['+234 803 000 0001']);
    const b = await importFingerprint(['a@x.example', 'b@x.example'], ['08030000001']);
    expect(a).toBe(b);
  });
});
