import { LOCAL_STORAGE_KEYS } from './local-storage-keys';
import {
  EVM_LOCAL_STORAGE_PREFIXES,
  SUPPORTED_EVM_STORAGE_CHAIN_IDS,
} from './local-storage-evm-keys';
import {
  SOLANA_LOCAL_STORAGE_PREFIXES,
  SOLANA_STORAGE_CHAIN_ID,
} from './local-storage-solana-keys';

export type ProjectStorageRetention = 'protected' | 'reclaimable' | 'migration';

export interface ProjectLocalStorageKeyInfo {
  retention: ProjectStorageRetention;
  reclaimPriority?: number;
}

const SUPPORTED_EVM_CHAIN_IDS = new Set<number>(
  SUPPORTED_EVM_STORAGE_CHAIN_IDS,
);
const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function isSupportedEvmChainId(value: string): boolean {
  return /^\d+$/.test(value) && SUPPORTED_EVM_CHAIN_IDS.has(Number(value));
}

function matchEvmChainKey(key: string, prefix: string): boolean {
  return key.startsWith(prefix) && isSupportedEvmChainId(key.slice(prefix.length));
}

function matchEvmAccountKey(key: string, prefix: string): boolean {
  if (!key.startsWith(prefix)) return false;
  const [chainId, account, ...rest] = key.slice(prefix.length).split(':');
  return rest.length === 0
    && isSupportedEvmChainId(chainId)
    && EVM_ADDRESS_PATTERN.test(account);
}

export function classifyProjectLocalStorageKey(key: string): ProjectLocalStorageKeyInfo | undefined {
  if (
    key === LOCAL_STORAGE_KEYS.userPreferences
    || key === LOCAL_STORAGE_KEYS.evmCustomTokens
    || key === LOCAL_STORAGE_KEYS.solanaCustomTokens
  ) return { retention: 'protected' };

  if (key === LOCAL_STORAGE_KEYS.staticBanners) {
    return { retention: 'reclaimable', reclaimPriority: 2 };
  }
  if (key === LOCAL_STORAGE_KEYS.legacyStaticAnnouncements) {
    return { retention: 'migration', reclaimPriority: 1 };
  }

  if (matchEvmChainKey(key, EVM_LOCAL_STORAGE_PREFIXES.legacyStaticTokenList)
    || matchEvmChainKey(key, EVM_LOCAL_STORAGE_PREFIXES.legacyStaticTokenRanking)) {
    return { retention: 'migration', reclaimPriority: 1 };
  }
  if (matchEvmChainKey(key, EVM_LOCAL_STORAGE_PREFIXES.tokenMetadata)) {
    return { retention: 'reclaimable', reclaimPriority: 3 };
  }
  if (matchEvmChainKey(key, EVM_LOCAL_STORAGE_PREFIXES.swapTokenSelection)) {
    return { retention: 'reclaimable', reclaimPriority: 4 };
  }

  const solanaSelectionPrefix = `${SOLANA_LOCAL_STORAGE_PREFIXES.swapTokenSelection}${SOLANA_STORAGE_CHAIN_ID}`;
  if (key === solanaSelectionPrefix) return { retention: 'reclaimable', reclaimPriority: 4 };
  if (key.startsWith(`${solanaSelectionPrefix}:`)
    && SOLANA_ADDRESS_PATTERN.test(key.slice(solanaSelectionPrefix.length + 1))) {
    return { retention: 'reclaimable', reclaimPriority: 4 };
  }

  if (matchEvmAccountKey(key, EVM_LOCAL_STORAGE_PREFIXES.tradeHistory)
    || matchEvmAccountKey(key, EVM_LOCAL_STORAGE_PREFIXES.pendingApprovalRevocations)
    || matchEvmAccountKey(key, EVM_LOCAL_STORAGE_PREFIXES.swapApprovalSubmission)
    || matchEvmAccountKey(key, EVM_LOCAL_STORAGE_PREFIXES.routefiSubmission)
    || matchEvmAccountKey(key, EVM_LOCAL_STORAGE_PREFIXES.unifiedSubmission)) {
    return { retention: 'protected' };
  }

  const solanaHistoryPrefix = `${SOLANA_LOCAL_STORAGE_PREFIXES.tradeHistory}${SOLANA_STORAGE_CHAIN_ID}:`;
  if (key.startsWith(solanaHistoryPrefix)
    && SOLANA_ADDRESS_PATTERN.test(key.slice(solanaHistoryPrefix.length))) {
    return { retention: 'protected' };
  }

  return undefined;
}

export function isProjectLocalStorageKey(key: string): boolean {
  return classifyProjectLocalStorageKey(key) !== undefined;
}
