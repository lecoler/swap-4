import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AggregateReadResult } from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';
import {
  clearCustomTokenImportProbeCache,
  consumeCustomTokenImportPoolKind,
  probeCustomTokenImport,
} from '../../src/ecosystems/evm/domains/tokens/custom-token-import-probe';
import { clearTokenMetadataCache } from '../../src/ecosystems/evm/domains/tokens/token-metadata-cache';
import {
  clearTokenBalanceCache,
  getTokenBalanceSnapshot,
} from '../../src/ecosystems/evm/domains/wallet/token-balances';

const tokenAddress = '0x2222222222222222222222222222222222222222';
const owner = '0x1111111111111111111111111111111111111111';

describe('custom token import probe', () => {
  beforeEach(() => {
    clearCustomTokenImportProbeCache();
    clearTokenBalanceCache();
    clearTokenMetadataCache();
  });

  it('aggregates metadata, connected-wallet balance, and pool kind, then primes their scoped caches', async () => {
    const execute = vi.fn(async (input: { plan: { items: Array<{ id: string }> } }): Promise<AggregateReadResult> => {
      expect(input.plan.items.map((item) => item.id)).toEqual([
        `metadata.${tokenAddress}.name`,
        `metadata.${tokenAddress}.symbol`,
        `metadata.${tokenAddress}.decimals`,
        'import.balance',
        'import.handlerPoolKind',
      ]);
      return {
        items: {},
        values: {
          [`metadata.${tokenAddress}.name`]: { address: tokenAddress, field: 'name', value: 'New Token' },
          [`metadata.${tokenAddress}.symbol`]: { address: tokenAddress, field: 'symbol', value: 'NEW' },
          [`metadata.${tokenAddress}.decimals`]: { address: tokenAddress, field: 'decimals', value: 6 },
          'import.balance': { raw: 4_200_000n },
          'import.handlerPoolKind': { [tokenAddress]: 'routefi' },
        },
      };
    });

    const result = await probeCustomTokenImport(56, tokenAddress, {
      owner,
      now: 1_000,
      execute: execute as typeof import('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan').executeAggregateReadPlan,
    });

    expect(result.token).toMatchObject({ symbol: 'NEW', name: 'New Token', decimals: 6 });
    expect(result.balance).toEqual({ raw: 4_200_000n, formatted: '4.2' });
    expect(result.poolKind).toBe('routefi');
    expect(getTokenBalanceSnapshot(owner, [result.token], 1_000).balances[`56:${tokenAddress}`]).toEqual(result.balance);
    expect(consumeCustomTokenImportPoolKind(56, tokenAddress, 1_000)).toBe('routefi');
    expect(consumeCustomTokenImportPoolKind(56, tokenAddress, 1_000)).toBeUndefined();
  });

  it('omits balanceOf when no wallet is connected', async () => {
    const execute = vi.fn(async (input: { plan: { items: Array<{ id: string }> } }): Promise<AggregateReadResult> => {
      expect(input.plan.items.some((item) => item.id === 'import.balance')).toBe(false);
      return {
        items: {},
        values: {
          [`metadata.${tokenAddress}.symbol`]: { address: tokenAddress, field: 'symbol', value: 'NEW' },
          [`metadata.${tokenAddress}.decimals`]: { address: tokenAddress, field: 'decimals', value: 18 },
          'import.handlerPoolKind': { [tokenAddress]: 'fourmeme' },
        },
      };
    });

    const result = await probeCustomTokenImport(56, tokenAddress, {
      now: 2_000,
      execute: execute as typeof import('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan').executeAggregateReadPlan,
    });

    expect(result.balance).toBeUndefined();
    expect(result.poolKind).toBe('fourmeme');
  });

  it('keeps a failed balance read unknown instead of caching a fake zero', async () => {
    const execute = vi.fn(async (): Promise<AggregateReadResult> => ({
      items: { 'import.balance': { success: false, returnData: '0x' } },
      values: {
        [`metadata.${tokenAddress}.symbol`]: { address: tokenAddress, field: 'symbol', value: 'NEW' },
        [`metadata.${tokenAddress}.decimals`]: { address: tokenAddress, field: 'decimals', value: 18 },
        'import.handlerPoolKind': { [tokenAddress]: 'routefi' },
      },
    }));

    const result = await probeCustomTokenImport(56, tokenAddress, {
      owner,
      now: 3_000,
      execute: execute as typeof import('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan').executeAggregateReadPlan,
    });
    const snapshot = getTokenBalanceSnapshot(owner, [result.token], 3_000);

    expect(result.balance).toBeUndefined();
    expect(snapshot.balances[`56:${tokenAddress}`]).toBeUndefined();
    expect(snapshot.states[`56:${tokenAddress}`]).toBe('error');
  });
});
