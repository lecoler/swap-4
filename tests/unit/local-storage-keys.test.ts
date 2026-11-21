import { describe, expect, it } from 'vitest';
import { EVM_CHAIN_DESCRIPTORS } from '../../src/config/evm-chains';
import { bscLimitTargetPriceKey, SUPPORTED_EVM_STORAGE_CHAIN_IDS } from '../../src/shared/storage/local-storage-evm-keys';
import {
  classifyProjectLocalStorageKey,
  isProjectLocalStorageKey,
} from '../../src/shared/storage/local-storage-key-registry';
import {
  LOCAL_STORAGE_KEYS,
} from '../../src/shared/storage/local-storage-keys';

const EVM_ACCOUNT = '0x1111111111111111111111111111111111111111';
const SOLANA_ACCOUNT = '9xQeWvG816bUx9EPfEZr1w7hYvYwqgqKQGJpVhVYfVJ';

describe('localStorage key registry', () => {
  it('keeps the storage allowlist aligned with selectable EVM chains', () => {
    expect([...SUPPORTED_EVM_STORAGE_CHAIN_IDS].sort((a, b) => a - b)).toEqual(
      EVM_CHAIN_DESCRIPTORS.map((chain) => chain.chainId).sort((a, b) => a - b),
    );
  });

  it('recognizes exact and validated dynamic keys used by this project', () => {
    expect(isProjectLocalStorageKey(LOCAL_STORAGE_KEYS.userPreferences)).toBe(true);
    expect(isProjectLocalStorageKey(`w:tx-history:56:${EVM_ACCOUNT}`)).toBe(true);
    expect(isProjectLocalStorageKey(`w.routefiSubmission.v1:8453:${EVM_ACCOUNT}`)).toBe(true);
    expect(isProjectLocalStorageKey(`w.unifiedSubmission.v1:56:${EVM_ACCOUNT}`)).toBe(true);
    expect(isProjectLocalStorageKey(`w.solana.swapTokens.v1:-1:${SOLANA_ACCOUNT}`)).toBe(true);
    expect(isProjectLocalStorageKey(`w:solana-tx-history:-1:${SOLANA_ACCOUNT}`)).toBe(true);
  });

  it('rejects stale, malformed, and unsupported-chain keys instead of trusting a namespace prefix', () => {
    expect(isProjectLocalStorageKey('w.unknown.v1')).toBe(false);
    expect(isProjectLocalStorageKey('routefi.backendTokens.v1')).toBe(false);
    expect(isProjectLocalStorageKey('w.staticData.tokenList.v1:56')).toBe(false);
    expect(isProjectLocalStorageKey('w:tx-history:56:0xabc')).toBe(false);
    expect(isProjectLocalStorageKey(`w:tx-history:999999:${EVM_ACCOUNT}`)).toBe(false);
  });

  it('marks only disposable data as reclaimable', () => {
    expect(classifyProjectLocalStorageKey(bscLimitTargetPriceKey(EVM_ACCOUNT, '0x' + 'ab'.repeat(32)))?.retention).toBe('protected');
    expect(classifyProjectLocalStorageKey(bscLimitTargetPriceKey(EVM_ACCOUNT, 'other'))).toBeUndefined();
    expect(classifyProjectLocalStorageKey(LOCAL_STORAGE_KEYS.evmCustomTokens)?.retention).toBe('protected');
    expect(classifyProjectLocalStorageKey(`w:tx-history:56:${EVM_ACCOUNT}`)?.retention).toBe('protected');
    expect(classifyProjectLocalStorageKey('w.staticData.tokenList.v2:56')).toBeUndefined();
    expect(classifyProjectLocalStorageKey('w.tokenMetadata.v2:56')?.retention).toBe('reclaimable');
  });
});
