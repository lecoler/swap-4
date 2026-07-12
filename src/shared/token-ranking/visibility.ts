const TOKEN_RANKING_VISIBILITY_KEY = 'w.tokenRanking.visible.v1';

type VisibilityStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): VisibilityStorage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

export function readTokenRankingVisibility(storage: Pick<Storage, 'getItem'> | undefined = defaultStorage()): boolean {
  try {
    const value = storage?.getItem(TOKEN_RANKING_VISIBILITY_KEY);
    return value === 'false' ? false : true;
  } catch {
    return true;
  }
}

export function writeTokenRankingVisibility(
  visible: boolean,
  storage: Pick<Storage, 'setItem'> | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(TOKEN_RANKING_VISIBILITY_KEY, String(visible));
  } catch {
    // The in-memory UI state remains valid when persistence is unavailable.
  }
}
