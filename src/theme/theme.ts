export type ThemeMode = 'light' | 'dark';

const THEME_KEY = 'momoswap.theme';

export function normalizeThemeMode(value: string | null | undefined): ThemeMode {
  return value === 'dark' ? 'dark' : 'light';
}

export function getStoredTheme(storage: Pick<Storage, 'getItem'> = localStorage): ThemeMode {
  return normalizeThemeMode(storage.getItem(THEME_KEY));
}

export function storeTheme(mode: ThemeMode, storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(THEME_KEY, mode);
}

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  return mode;
}

export function applyTheme(mode: ThemeMode, root: HTMLElement = document.documentElement) {
  // 主题只保留用户明确选择的白天/暗夜，避免跟随系统导致界面状态不稳定。
  root.dataset.theme = resolveTheme(mode);
  root.dataset.themeMode = mode;
}
