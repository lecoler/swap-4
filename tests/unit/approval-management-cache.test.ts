import { beforeEach, describe, expect, it } from 'vitest';
import {
  APPROVAL_CACHE_FRESH_TTL_MS,
  APPROVAL_CACHE_MAX_STALE_MS,
  APPROVAL_CACHE_SCHEMA_VERSION,
  buildApprovalCacheKey,
  clearApprovalCacheForTests,
  readApprovalCache,
  resolveApprovalCacheFreshness,
  writeApprovalCache,
} from '../../src/ecosystems/evm/features/approval-management/approval-cache';

const account = '0x1111111111111111111111111111111111111111' as const;

describe('approval management cache', () => {
  beforeEach(() => clearApprovalCacheForTests());

  it('isolates records by schema, chain and wallet', () => {
    expect(buildApprovalCacheKey(56, account)).toBe(`${APPROVAL_CACHE_SCHEMA_VERSION}:56:${account}`);
  });

  it('distinguishes fresh, stale and expired snapshots', () => {
    const fetchedAt = 1_000_000;
    expect(resolveApprovalCacheFreshness(fetchedAt + APPROVAL_CACHE_FRESH_TTL_MS, fetchedAt)).toBe('fresh');
    expect(resolveApprovalCacheFreshness(fetchedAt + APPROVAL_CACHE_FRESH_TTL_MS + 1, fetchedAt)).toBe('stale');
    expect(resolveApprovalCacheFreshness(fetchedAt + APPROVAL_CACHE_MAX_STALE_MS + 1, fetchedAt)).toBe('expired');
  });

  it('keeps a session-memory fallback when IndexedDB is unavailable', async () => {
    await writeApprovalCache({
      key: buildApprovalCacheKey(56, account),
      chainId: 56,
      account,
      fetchedAt: 1_000,
      status: 'complete',
      candidates: [],
      schemaVersion: APPROVAL_CACHE_SCHEMA_VERSION,
    });

    await expect(readApprovalCache(56, account, 1_100)).resolves.toMatchObject({
      freshness: 'fresh',
      snapshot: { chainId: 56, account },
    });
  });
});
