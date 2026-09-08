import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters } from 'viem';
import { readTokenBalancesInfoQueuedMulticall } from '../../src/ecosystems/evm/domains/wallet/balances';
import { tokenKey } from '../../src/ecosystems/evm/domains/tokens/token-selector-model';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const reads = vi.hoisted(() => ({ queue: vi.fn(), cache: vi.fn() }));
vi.mock('../../src/ecosystems/evm/domains/rpc/read-multicall', () => ({ queueReadMulticall: reads.queue }));
vi.mock('../../src/ecosystems/evm/domains/wallet/balance-readiness', () => ({ setCachedBalance: reads.cache }));
const owner = '0x1111111111111111111111111111111111111111';
const tokenA: Token = { chainId: 56, address: '0x2222222222222222222222222222222222222222', symbol: 'A', decimals: 18 };
const tokenB: Token = { ...tokenA, address: '0x3333333333333333333333333333333333333333', symbol: 'B' };
beforeEach(() => { reads.queue.mockReset(); reads.cache.mockReset(); });

describe('queued balances preserve failed items as unknown', () => {
  it.each(['reverted', 'malformed', 'network'])('rejects when all reads are %s so the caller can fall back', async (failure) => {
    reads.queue.mockImplementation(async () => {
      if (failure === 'network') throw new Error('RPC unavailable');
      return { success: failure !== 'reverted', returnData: '0x' };
    });
    await expect(readTokenBalancesInfoQueuedMulticall(owner, [tokenA, tokenB]))
      .rejects.toThrow('Unable to read token balances');
    expect(reads.cache).not.toHaveBeenCalled();
  });

  it('returns an empty result without requests for an empty selection', async () => {
    await expect(readTokenBalancesInfoQueuedMulticall(owner, [])).resolves.toEqual({});
    expect(reads.queue).not.toHaveBeenCalled();
  });

  it.each(['reverted', 'malformed', 'network'])('preserves another successful zero balance when one read is %s', async (failure) => {
    reads.queue.mockImplementation(async ({ target }) => {
      if (target === tokenA.address) return { success: true, returnData: encodeAbiParameters([{ type: 'uint256' }], [0n]) };
      if (failure === 'network') throw new Error('RPC unavailable');
      return { success: failure !== 'reverted', returnData: '0x' };
    });
    const result = await readTokenBalancesInfoQueuedMulticall(owner, [tokenA, tokenB]);
    expect(result).toEqual({ [tokenKey(tokenA)]: { raw: 0n, formatted: '0' } });
    expect(result[tokenKey(tokenB)]).toBeUndefined();
    expect(reads.cache).toHaveBeenCalledOnce();
    expect(reads.cache).toHaveBeenCalledWith({ chainId: 56, owner, token: tokenA.address, balance: 0n });
  });
});
