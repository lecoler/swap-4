import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeFunctionData, erc20Abi } from 'viem';
import { MAX_UINT256_APPROVAL } from '../../src/ecosystems/evm/domains/wallet/approval';
import {
  clearAllowanceReadinessCache,
  ensureAllowanceReady,
  getCachedAllowance,
  markAllowanceStale,
  refreshApprovedAllowanceFromTx,
  setCachedAllowance,
} from '../../src/ecosystems/evm/domains/wallet/allowance-readiness';

const key = {
  chainId: 56,
  token: '0x2222222222222222222222222222222222222222' as `0x${string}`,
  owner: '0x1111111111111111111111111111111111111111' as `0x${string}`,
  spender: '0x3333333333333333333333333333333333333333' as `0x${string}`,
};

describe('allowance readiness cache', () => {
  beforeEach(() => {
    clearAllowanceReadinessCache();
  });

  it('reads once per key and reuses cached allowance for amount changes', async () => {
    const read = vi.fn().mockResolvedValue(123n);

    await expect(ensureAllowanceReady({ ...key, read })).resolves.toBe(123n);
    await expect(ensureAllowanceReady({ ...key, read })).resolves.toBe(123n);

    expect(read).toHaveBeenCalledOnce();
  });

  it('treats native input as allowance-ready without calling a reader', async () => {
    const read = vi.fn().mockResolvedValue(123n);

    await expect(ensureAllowanceReady({
      ...key,
      token: '0x0000000000000000000000000000000000000000',
      read,
    })).resolves.toBe(0n);

    expect(read).not.toHaveBeenCalled();
  });

  it('dedupes concurrent fallback reads for the same key', async () => {
    const read = vi.fn().mockResolvedValue(456n);

    await expect(Promise.all([
      ensureAllowanceReady({ ...key, read }),
      ensureAllowanceReady({ ...key, read }),
    ])).resolves.toEqual([456n, 456n]);

    expect(read).toHaveBeenCalledOnce();
  });

  it('re-reads immediately when the cached entry is failed or stale', async () => {
    const read = vi.fn().mockResolvedValue(789n);
    setCachedAllowance({ ...key, allowance: 0n, status: 'failed' });
    await expect(ensureAllowanceReady({ ...key, read })).resolves.toBe(789n);
    expect(read).toHaveBeenCalledOnce();

    markAllowanceStale(key);
    await expect(ensureAllowanceReady({ ...key, read })).resolves.toBe(789n);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('supports optimistic max allowance after approve receipt', () => {
    setCachedAllowance({ ...key, allowance: MAX_UINT256_APPROVAL, status: 'ready' });

    expect(getCachedAllowance(key)?.allowance).toBe(MAX_UINT256_APPROVAL);
  });

  it('rechecks and replaces the cached allowance after approval confirmation', async () => {
    const read = vi.fn().mockResolvedValue(987n);
    const approveTx = {
      to: key.token,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'approve',
        args: [key.spender, MAX_UINT256_APPROVAL],
      }),
    };

    await expect(refreshApprovedAllowanceFromTx({
      chainId: key.chainId,
      owner: key.owner,
      approveTx,
      read,
    })).resolves.toBe(true);

    expect(read).toHaveBeenCalledOnce();
    expect(getCachedAllowance(key)?.allowance).toBe(987n);
  });

  it('keeps the encoded reset amount when the post-receipt allowance read fails', async () => {
    const approveTx = {
      to: key.token,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'approve',
        args: [key.spender, 0n],
      }),
    };

    await expect(refreshApprovedAllowanceFromTx({
      chainId: key.chainId,
      owner: key.owner,
      approveTx,
      read: vi.fn().mockRejectedValue(new Error('temporary RPC failure')),
    })).resolves.toBe(true);

    expect(getCachedAllowance(key)?.allowance).toBe(0n);
  });
});
