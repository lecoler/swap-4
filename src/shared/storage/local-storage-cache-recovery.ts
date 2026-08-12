import type { UserPreferences } from '../preferences/user-preferences';

type CacheStorage = Pick<Storage, 'setItem'> & Partial<Pick<Storage, 'getItem' | 'key' | 'length' | 'removeItem'>>;

const OBSOLETE_CACHE_KEYS = new Set([
  'routefi.backendTokens.v1',
]);

const OBSOLETE_CACHE_PREFIXES = [
  'w.staticData.banners.v1:',
  'w.staticData.tokenList.v1:',
  'w.staticData.tokenRanking.v1:',
  'w.staticData.announcements.v1:',
  'w.tokenMetadata.v1:',
  'momoswap.tokenMetadata.v1:',
] as const;

const REGENERABLE_CACHE_KEYS = new Set([
  'w.staticData.banners.v2',
  'w.staticData.announcements.v1',
]);

const REGENERABLE_CACHE_PREFIXES = [
  'w.staticData.tokenList.v2:',
  'w.staticData.tokenRanking.v2:',
  'w.tokenMetadata.v2:',
] as const;

const SIMPLE_PREFERENCE_KEYS = {
  appearance: ['theme', 'locale'],
  navigation: ['networkKind', 'selectedEvmChainId'],
  swap: ['slippageBps', 'autoSlippageEnabled', 'gasSavingBatchEnabled', 'expertModeEnabled', 'approvalMode'],
  ui: ['tokenRankingVisible', 'announcementLatestReadId'],
  walletHints: ['lastEvmWalletId', 'lastSolanaWalletId'],
} as const;

const MAX_STORED_STRING_LENGTH = 64;
const MAX_CHAIN_SETTINGS = 32;

interface CacheCandidate {
  key: string;
  obsolete: boolean;
  storedLength: number;
}

function emptyPreferences(): UserPreferences {
  return { schemaVersion: 2, appearance: {}, navigation: {}, swap: {}, ui: {}, chainSettings: {}, walletHints: {} };
}

export function compactUserPreferences(preferences: UserPreferences): UserPreferences {
  const compact = emptyPreferences();
  for (const [section, keys] of Object.entries(SIMPLE_PREFERENCE_KEYS)) {
    const source = preferences[section as keyof typeof SIMPLE_PREFERENCE_KEYS] as Record<string, unknown>;
    const target = compact[section as keyof typeof SIMPLE_PREFERENCE_KEYS] as Record<string, unknown>;
    for (const key of keys) {
      const value = source[key];
      if (typeof value === 'boolean'
        || (typeof value === 'number' && Number.isFinite(value))
        || (typeof value === 'string' && value.length <= MAX_STORED_STRING_LENGTH)) target[key] = value;
    }
  }
  let storedChains = 0;
  for (const chainId in preferences.chainSettings) {
    if (storedChains >= MAX_CHAIN_SETTINGS) break;
    const gasSpeed = preferences.chainSettings[chainId]?.gasSpeed;
    if (!/^\d{1,10}$/.test(chainId) || typeof gasSpeed !== 'string' || gasSpeed.length > MAX_STORED_STRING_LENGTH) continue;
    compact.chainSettings[chainId] = { gasSpeed };
    storedChains += 1;
  }
  return compact;
}

export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; name?: unknown };
  return candidate.name === 'QuotaExceededError'
    || candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || candidate.code === 22
    || candidate.code === 1014;
}

function isObsoleteCacheKey(key: string): boolean {
  return OBSOLETE_CACHE_KEYS.has(key)
    || OBSOLETE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function isRegenerableCacheKey(key: string): boolean {
  return isObsoleteCacheKey(key)
    || REGENERABLE_CACHE_KEYS.has(key)
    || REGENERABLE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function listStorageKeys(storage: CacheStorage): string[] {
  try {
    if (typeof storage.key !== 'function' || typeof storage.length !== 'number') {
      return [...OBSOLETE_CACHE_KEYS, ...REGENERABLE_CACHE_KEYS];
    }
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key) keys.push(key);
    }
    return keys;
  } catch {
    return [...OBSOLETE_CACHE_KEYS, ...REGENERABLE_CACHE_KEYS];
  }
}

function storedLength(storage: CacheStorage, key: string): number {
  if (typeof storage.getItem !== 'function') return 0;
  try {
    return storage.getItem(key)?.length ?? 0;
  } catch {
    return 0;
  }
}

function removeCache(storage: CacheStorage, key: string): boolean {
  if (typeof storage.removeItem !== 'function') return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function cacheCandidates(storage: CacheStorage, protectedKey?: string): CacheCandidate[] {
  return [...new Set(listStorageKeys(storage))]
    .filter((key) => key !== protectedKey && isRegenerableCacheKey(key))
    .map((key) => ({
      key,
      obsolete: isObsoleteCacheKey(key),
      storedLength: storedLength(storage, key),
    }))
    .sort((left, right) => Number(right.obsolete) - Number(left.obsolete)
      || right.storedLength - left.storedLength);
}

export function removeObsoleteLocalStorageCaches(storage: CacheStorage): number {
  let removed = 0;
  for (const candidate of cacheCandidates(storage)) {
    if (!candidate.obsolete || !removeCache(storage, candidate.key)) continue;
    removed += 1;
  }
  return removed;
}

export function retryLocalStorageWriteAfterCacheCleanup(
  storage: CacheStorage,
  key: string,
  value: string,
): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch (error) {
    if (!isQuotaExceededError(error)) return false;
  }
  for (const candidate of cacheCandidates(storage, key)) {
    if (!removeCache(storage, candidate.key)) continue;
    try {
      storage.setItem(key, value);
      return true;
    } catch (error) {
      if (!isQuotaExceededError(error)) return false;
    }
  }
  return false;
}

export function recoverUserPreferencesWrite(
  storage: CacheStorage,
  preferences: UserPreferences,
  error: unknown,
): boolean {
  return isQuotaExceededError(error)
    && retryLocalStorageWriteAfterCacheCleanup(
      storage,
      'w.userPreferences.v2',
      JSON.stringify(compactUserPreferences(preferences)),
    );
}
