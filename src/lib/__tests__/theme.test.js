import { describe, expect, it } from 'vitest';
import { resolveTheme } from '../theme';

describe('resolveTheme', () => {
  it('honours an explicit choice regardless of the device', () => {
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('dark', true)).toBe('dark');
  });

  it('follows the device on system', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
  });

  it('defaults to dark when nothing valid is saved', () => {
    expect(resolveTheme(undefined, true)).toBe('dark');
    expect(resolveTheme('sepia', true)).toBe('dark');
  });
});
