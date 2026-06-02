import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyTheme, getStoredTheme, nextThemeMode, resolveTheme, storeTheme } from '../theme/theme';

describe('theme', () => {
  it('normalizes stored theme mode', () => {
    const storage = { getItem: vi.fn(() => 'unexpected') };
    expect(getStoredTheme(storage)).toBe('system');
  });

  it('stores theme mode and resolves system preference', () => {
    const storage = { setItem: vi.fn() };
    storeTheme('dark', storage);
    expect(storage.setItem).toHaveBeenCalledWith('momoswap.theme', 'dark');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('applies resolved theme to document root', () => {
    const root = document.createElement('html');
    applyTheme('light', root);
    expect(root.dataset.theme).toBe('light');
    expect(root.dataset.themeMode).toBe('light');
  });

  it('cycles theme modes', () => {
    expect(nextThemeMode('system')).toBe('light');
    expect(nextThemeMode('light')).toBe('dark');
    expect(nextThemeMode('dark')).toBe('system');
  });

  it('defines the technology color and motion tokens', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    expect(css).toContain('--accent: #14c8a8');
    expect(css).toContain('--tech-blue: #2f80ff');
    expect(css).toContain("--overlay: rgba(0, 0, 0, 0.62)");
    expect(css).toContain('@keyframes dialogFadeIn');
    expect(css).toContain('@keyframes sheetSlideUp');
    expect(css).toContain('--motion-normal: 200ms ease');
  });
});
