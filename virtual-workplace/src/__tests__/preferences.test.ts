import { resolveTheme } from '../design-system/theme';
import { clampPanelWidth, sanitise, DEFAULT_PREFERENCES } from '../design-system/preferences';

describe('theme preferences', () => {
  it('resolves System default from the device', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
  it('clamps the context panel to 300–340 px', () => {
    expect(clampPanelWidth(100)).toBe(300);
    expect(clampPanelWidth(500)).toBe(340);
    expect(clampPanelWidth(320)).toBe(320);
  });
  it('drops invalid stored values', () => {
    expect(sanitise({ theme: 'neon', contextPanelWidth: 9999 })).toEqual({ ...DEFAULT_PREFERENCES, contextPanelWidth: 340 });
    expect(sanitise(null)).toEqual(DEFAULT_PREFERENCES);
  });
});
