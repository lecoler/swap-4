import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APPROVAL_CACHE_FRESH_TTL_MS,
  APPROVAL_CACHE_SCHEMA_VERSION,
  buildApprovalCacheKey,
  clearApprovalCacheForTests,
  writeApprovalCache,
} from '../../src/ecosystems/evm/features/approval-management/approval-cache';
import { loadExternalApprovalDiscovery } from '../../src/ecosystems/evm/features/approval-management/approval-external-runtime';
import type { GoPlusApprovalClient } from '../../src/ecosystems/evm/features/approval-management/goplus-approval-provider';

const account = '0x1111111111111111111111111111111111111111' as const;

describe('external approval discovery runtime', () => {
  beforeEach(() => clearApprovalCacheForTests());

  it('does not enable the third-party request on an unverified chain', async () => {
    const getTokenApprovals = vi.fn();
    await expect(loadExternalApprovalDiscovery({
      chainId: 196,
      account,
      client: { getTokenApprovals } as unknown as GoPlusApprovalClient,
    })).resolves.toBeUndefined();
    expect(getTokenApprovals).not.toHaveBeenCalled();
  });

  it('uses a fresh wallet-and-chain cache without another provider request', async () => {
    await writeApprovalCache({
      key: buildApprovalCacheKey(56, account),
      chainId: 56,
      account,
      fetchedAt: Date.now(),
      status: 'complete',
      candidates: [],
      schemaVersion: APPROVAL_CACHE_SCHEMA_VERSION,
    });
    const getTokenApprovals = vi.fn();
    await expect(loadExternalApprovalDiscovery({
      chainId: 56,
      account,
      client: { getTokenApprovals } as unknown as GoPlusApprovalClient,
    })).resolves.toMatchObject({ fromCache: true, warning: false });
    expect(getTokenApprovals).not.toHaveBeenCalled();
  });

  it('bypasses a fresh cache after an explicit user refresh', async () => {
    await writeApprovalCache({
      key: buildApprovalCacheKey(56, account),
      chainId: 56,
      account,
      fetchedAt: Date.now(),
      status: 'complete',
      candidates: [],
      schemaVersion: APPROVAL_CACHE_SCHEMA_VERSION,
    });
    const getTokenApprovals = vi.fn(async () => ({ status: 'complete' as const, candidates: [] }));

    await expect(loadExternalApprovalDiscovery({
      chainId: 56,
      account,
      force: true,
      client: { getTokenApprovals } as unknown as GoPlusApprovalClient,
    })).resolves.toMatchObject({ fromCache: false, warning: false });
    expect(getTokenApprovals).toHaveBeenCalledOnce();
  });

  it('keeps stale data visible and reports a generic partial warning when refresh fails', async () => {
    await writeApprovalCache({
      key: buildApprovalCacheKey(56, account),
      chainId: 56,
      account,
      fetchedAt: Date.now() - APPROVAL_CACHE_FRESH_TTL_MS - 1,
      status: 'complete',
      candidates: [],
      schemaVersion: APPROVAL_CACHE_SCHEMA_VERSION,
    });
    const onStaleCache = vi.fn();
    const getTokenApprovals = vi.fn(async () => {
      throw new Error('provider details');
    });

    await expect(loadExternalApprovalDiscovery({
      chainId: 56,
      account,
      client: { getTokenApprovals } as unknown as GoPlusApprovalClient,
      onStaleCache,
    })).resolves.toMatchObject({ fromCache: true, warning: true });
    expect(onStaleCache).toHaveBeenCalledOnce();
  });
});
