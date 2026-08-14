import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  buildSwapApprovalDecisionKey,
  clearSwapAllowanceSnapshots,
  ensureSwapAllowanceSnapshot,
  getSwapAllowanceSnapshot,
  markSwapAllowanceSnapshotStale,
  refreshSwapAllowanceFromApproveTx,
  refreshSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshotQuietly,
  shouldPeriodicallyRefreshSwapAllowance,
  subscribeSwapAllowanceSnapshots,
} from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';
import { MAX_UINT256_APPROVAL } from '../../src/ecosystems/evm/domains/wallet/approval';
import { buildErc20ApprovalTransaction } from '../../src/ecosystems/evm/domains/wallet/approval-transaction';

const context = {
  chainId: 56,
  account: '0x1111111111111111111111111111111111111111',
  token: '0x2222222222222222222222222222222222222222',
  spender: '0x3333333333333333333333333333333333333333',
} as const;

describe('swap allowance snapshot', () => {
  beforeEach(() => clearSwapAllowanceSnapshots());

  it('deduplicates concurrent reads and caches raw allowance', async () => {
    const read = vi.fn(async () => 123n);
    const [left, right] = await Promise.all([
      ensureSwapAllowanceSnapshot({ ...context, read }),
      ensureSwapAllowanceSnapshot({ ...context, read }),
    ]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(left).toEqual(right);
    expect(left).toMatchObject({ status: 'ready', allowance: 123n });
  });

  it('forces a new revision and never retains allowance in stale or unknown states', async () => {
    await ensureSwapAllowanceSnapshot({ ...context, read: async () => 123n });
    const stale = markSwapAllowanceSnapshotStale(context);
    expect(stale.status).toBe('stale');
    expect('allowance' in stale).toBe(false);
    await expect(refreshSwapAllowanceSnapshot({
      ...context,
      read: async () => {
        throw new Error('rpc');
      },
    })).rejects.toThrow('rpc');
    const unknown = getSwapAllowanceSnapshot(context);
    expect(unknown.status).toBe('unknown');
    expect('allowance' in unknown).toBe(false);
  });

  it('includes complete context, revision, mode and amount in decision keys', () => {
    const base = {
      ...context,
      snapshotRevision: 1,
      sourceId: 'internal' as const,
      mode: 'exact' as const,
      requiredAmount: 10n,
    };
    expect(buildSwapApprovalDecisionKey(base)).not.toBe(buildSwapApprovalDecisionKey({
      ...base,
      account: '0x4444444444444444444444444444444444444444',
    }));
    expect(buildSwapApprovalDecisionKey(base)).not.toBe(buildSwapApprovalDecisionKey({
      ...base,
      mode: 'unlimited',
    }));
    expect(buildSwapApprovalDecisionKey(base)).not.toBe(buildSwapApprovalDecisionKey({
      ...base,
      sourceId: 'routefi',
    }));
    expect(buildSwapApprovalDecisionKey(base)).not.toBe(buildSwapApprovalDecisionKey({
      ...base,
      contextRevision: '2',
    }));
  });

  it('quietly refreshes observation time without changing revision when allowance is unchanged', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSwapAllowanceSnapshots(listener);
    const initial = await ensureSwapAllowanceSnapshot({
      ...context,
      read: async () => 123n,
    });
    listener.mockClear();
    const refreshed = await refreshSwapAllowanceSnapshotQuietly({
      ...context,
      read: async () => 123n,
    });
    expect(refreshed).toMatchObject({
      status: 'ready',
      allowance: 123n,
      revision: initial.revision,
    });
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('bumps revision on quiet reconciliation changes and retains ready data on polling failure', async () => {
    const initial = await ensureSwapAllowanceSnapshot({
      ...context,
      read: async () => 123n,
    });
    const changed = await refreshSwapAllowanceSnapshotQuietly({
      ...context,
      read: async () => 100n,
    });
    expect(changed).toMatchObject({
      status: 'ready',
      allowance: 100n,
      revision: initial.revision + 1,
    });
    await expect(refreshSwapAllowanceSnapshotQuietly({
      ...context,
      read: async () => {
        throw new Error('rpc');
      },
    })).rejects.toThrow('rpc');
    expect(getSwapAllowanceSnapshot(context)).toMatchObject({
      status: 'ready',
      allowance: 100n,
      revision: changed.revision,
    });
  });

  it('reruns a forced receipt refresh when an older quiet read was invalidated', async () => {
    await ensureSwapAllowanceSnapshot({
      ...context,
      read: async () => 0n,
    });
    let resolveQuietRead: ((allowance: bigint) => void) | undefined;
    const quietRead = vi.fn(() => new Promise<bigint>((resolve) => {
      resolveQuietRead = resolve;
    }));
    const pendingQuietRefresh = refreshSwapAllowanceSnapshotQuietly({
      ...context,
      read: quietRead,
    });
    await vi.waitFor(() => expect(quietRead).toHaveBeenCalledOnce());

    markSwapAllowanceSnapshotStale(context);
    const receiptRead = vi.fn(async () => 100n);
    const receiptRefresh = refreshSwapAllowanceSnapshot({
      ...context,
      read: receiptRead,
    });
    resolveQuietRead?.(0n);

    await expect(receiptRefresh).resolves.toMatchObject({
      status: 'ready',
      allowance: 100n,
    });
    await pendingQuietRefresh;
    expect(receiptRead).toHaveBeenCalledOnce();
    expect(getSwapAllowanceSnapshot(context)).toMatchObject({
      status: 'ready',
      allowance: 100n,
    });
  });

  it('reruns a receipt refresh when a quiet read starts after invalidation', async () => {
    await ensureSwapAllowanceSnapshot({
      ...context,
      read: async () => 0n,
    });
    markSwapAllowanceSnapshotStale(context);

    let resolveQuietRead: ((allowance: bigint) => void) | undefined;
    const quietRead = vi.fn(() => new Promise<bigint>((resolve) => {
      resolveQuietRead = resolve;
    }));
    const pendingQuietRefresh = refreshSwapAllowanceSnapshotQuietly({
      ...context,
      read: quietRead,
    });
    await vi.waitFor(() => expect(quietRead).toHaveBeenCalledOnce());

    const receiptRead = vi.fn(async () => 100n);
    const receiptRefresh = refreshSwapAllowanceSnapshot({
      ...context,
      read: receiptRead,
    });
    resolveQuietRead?.(0n);

    await pendingQuietRefresh;
    await expect(receiptRefresh).resolves.toMatchObject({
      status: 'ready',
      allowance: 100n,
    });
    expect(receiptRead).toHaveBeenCalledOnce();
    expect(getSwapAllowanceSnapshot(context)).toMatchObject({
      status: 'ready',
      allowance: 100n,
    });
  });

  it('can reconcile a confirmed approval through the selected wallet provider', async () => {
    const readContract = vi.fn(async () => 456n);
    const snapshot = await refreshSwapAllowanceFromApproveTx({
      chainId: context.chainId,
      account: context.account,
      approveTx: buildErc20ApprovalTransaction(context.token, context.spender, 456n),
      client: { readContract },
    });

    expect(readContract).toHaveBeenCalledWith(expect.objectContaining({
      address: context.token,
      functionName: 'allowance',
      args: [context.account, context.spender],
    }));
    expect(snapshot).toMatchObject({ status: 'ready', allowance: 456n });
  });

  it('only removes confirmed MAX unlimited allowance from periodic polling', () => {
    const finite = {
      ...context,
      status: 'ready' as const,
      allowance: MAX_UINT256_APPROVAL - 1n,
      revision: 1,
      observedAt: Date.now(),
    };
    expect(shouldPeriodicallyRefreshSwapAllowance(finite, 'unlimited')).toBe(true);
    expect(shouldPeriodicallyRefreshSwapAllowance({
      ...finite,
      allowance: MAX_UINT256_APPROVAL,
    }, 'unlimited')).toBe(false);
    expect(shouldPeriodicallyRefreshSwapAllowance({
      ...finite,
      allowance: MAX_UINT256_APPROVAL,
    }, 'exact')).toBe(true);
  });
});
