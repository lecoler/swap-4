import { readUserPreferences, setUserPreference } from '../preferences/user-preferences';

type VisibilityStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): VisibilityStorage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

export function readTokenRankingVisibility(storage: Pick<Storage, 'getItem'> | undefined = defaultStorage()): boolean {
  try {
    const stored = readUserPreferences(storage).ui.tokenRankingVisible;
    return typeof stored === 'boolean' ? stored : true;
  } catch {
    return true;
  }
}

export function writeTokenRankingVisibility(
  visible: boolean,
  storage: (Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem'>>) | undefined = defaultStorage(),
): void {
  try {
    setUserPreference('ui', 'tokenRankingVisible', visible, storage);
  } catch {
    // The in-memory UI state remains valid when persistence is unavailable.
  }
}
