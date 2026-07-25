import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  buildSwapApprovalDecisionKey,
  clearSwapAllowanceSnapshots,
  ensureSwapAllowanceSnapshot,
  getSwapAllowanceSnapshot,
  markSwapAllowanceSnapshotStale,
  refreshSwapAllowanceSnapshot,
} from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';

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
  });
});
