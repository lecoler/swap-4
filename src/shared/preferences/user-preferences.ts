export const USER_PREFERENCES_STORAGE_KEY = 'w.userPreferences.v2';

export interface UserPreferences {
  schemaVersion: 2;
  appearance: { theme?: 'light' | 'dark'; locale?: 'en-US' | 'zh-CN' | 'zh-TW' | 'ko-KR' | 'ja-JP' };
  navigation: { networkKind?: 'evm' | 'solana'; selectedEvmChainId?: number };
  swap: {
    slippageBps?: number;
    autoSlippageEnabled?: boolean;
    gasSavingBatchEnabled?: boolean;
    expertModeEnabled?: boolean;
    approvalMode?: 'exact' | 'unlimited';
  };
  ui: { tokenRankingVisible?: boolean; announcementLatestReadId?: string };
  chainSettings: Record<string, { gasSpeed?: string }>;
  walletHints: { lastEvmWalletId?: string; lastSolanaWalletId?: string };
}

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem' | 'removeItem'>>;
type SimplePreferenceSection = 'appearance' | 'navigation' | 'swap' | 'ui' | 'walletHints';

let pendingPreferenceWrite: readonly [object, UserPreferences] | undefined;

function emptyPreferences(): UserPreferences {
  return { schemaVersion: 2, appearance: {}, navigation: {}, swap: {}, ui: {}, chainSettings: {}, walletHints: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function parsePreferences(raw: string | null): UserPreferences {
  const value = JSON.parse(raw ?? '') as Record<string, unknown>;
  if (!isRecord(value) || value.schemaVersion !== 2) return emptyPreferences();
  const preferences = { ...emptyPreferences(), ...value, schemaVersion: 2 } as UserPreferences & Record<string, unknown>;
  for (const section of ['appearance', 'navigation', 'swap', 'ui', 'chainSettings', 'walletHints']) {
    if (!isRecord(preferences[section])) preferences[section] = {};
  }
  return preferences;
}

function defaultStorage(): Storage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage;
}

function schedulePreferenceWriteRecovery(storage: WriteStorage, error: unknown): void {
  void import('../storage/local-storage-cache-recovery')
    .then((module) => {
      const pending = pendingPreferenceWrite;
      if (pending?.[0] === storage && module.recoverUserPreferencesWrite(storage, pending[1], error)) {
        pendingPreferenceWrite = undefined;
      }
    }, () => undefined);
}

export function readUserPreferences(storage: ReadStorage | undefined = defaultStorage()): UserPreferences {
  if (!storage) return emptyPreferences();
  try {
    return pendingPreferenceWrite?.[0] === storage
      ? pendingPreferenceWrite[1]
      : parsePreferences(storage.getItem(USER_PREFERENCES_STORAGE_KEY));
  } catch {
    return emptyPreferences();
  }
}

export function updateUserPreferences(update: (preferences: UserPreferences) => void, storage: WriteStorage | undefined = defaultStorage()): void {
  if (!storage) return;
  const preferences = readUserPreferences(storage as ReadStorage);
  update(preferences);
  try {
    storage.setItem(USER_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    if (pendingPreferenceWrite?.[0] === storage) pendingPreferenceWrite = undefined;
  } catch (error) {
    pendingPreferenceWrite = [storage, preferences];
    schedulePreferenceWriteRecovery(storage, error);
  }
}

export function setUserPreference<S extends SimplePreferenceSection, K extends keyof UserPreferences[S]>(
  section: S,
  key: K,
  value: UserPreferences[S][K],
  storage?: WriteStorage,
): void {
  updateUserPreferences((preferences) => {
    preferences[section][key] = value;
  }, storage);
}
