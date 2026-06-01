export type ThemeMode = 'system' | 'light' | 'dark';

const THEME_KEY = 'momoswap.theme';

export function normalizeThemeMode(value: string | null | undefined): ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function getStoredTheme(storage: Pick<Storage, 'getItem'> = localStorage): ThemeMode {
  return normalizeThemeMode(storage.getItem(THEME_KEY));
}

export function storeTheme(mode: ThemeMode, storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(THEME_KEY, mode);
}

export function resolveTheme(mode: ThemeMode, prefersDark = false): 'light' | 'dark' {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

export function applyTheme(mode: ThemeMode, root: HTMLElement = document.documentElement) {
  const prefersDark =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  // DOM 上只写最终主题，用户选择的 system 仍保存在 localStorage 中。
  root.dataset.theme = resolveTheme(mode, Boolean(prefersDark));
  root.dataset.themeMode = mode;
}

export function nextThemeMode(mode: ThemeMode): ThemeMode {
  if (mode === 'system') return 'light';
  if (mode === 'light') return 'dark';
  return 'system';
}
