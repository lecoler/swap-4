import { readUserPreferences, setUserPreference } from '../preferences/user-preferences';

export type ThemeMode = 'light' | 'dark';

function normalizeThemeMode(value: string | null | undefined): ThemeMode {
  return value === 'dark' ? 'dark' : 'light';
}

export function getStoredTheme(storage: Pick<Storage, 'getItem'> = localStorage): ThemeMode {
  return normalizeThemeMode(readUserPreferences(storage).appearance.theme);
}

export function storeTheme(mode: ThemeMode, storage: Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>> = localStorage) {
  setUserPreference('appearance', 'theme', mode, storage);
}

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  return mode;
}

export function applyTheme(mode: ThemeMode, root: HTMLElement = document.documentElement) {
  // 主题只保留用户明确选择的白天/暗夜，避免跟随系统导致界面状态不稳定。
  root.dataset.theme = resolveTheme(mode);
  root.dataset.themeMode = mode;
}
