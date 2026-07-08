import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearLiquidityAdapterRegistry,
  loadLiquidityAdapter,
  registerLiquidityAdapter,
  unregisterLiquidityAdapter,
} from '../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter-registry';
import type { LiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter';

function adapter(dexType: LiquidityAdapter['dexType']): LiquidityAdapter {
  return {
    dexType,
    getPool: vi.fn(),
    getUserPosition: vi.fn(),
    buildAddLiquidityTx: vi.fn(),
    buildRemoveLiquidityTx: vi.fn(),
  };
}

describe('liquidity adapter registry', () => {
  afterEach(() => clearLiquidityAdapterRegistry());

  it('loads only the requested dexType adapter', async () => {
    const pancakeLoader = vi.fn(async () => adapter('pancake-v2'));
    const uniswapLoader = vi.fn(async () => adapter('uniswap-v3'));
    registerLiquidityAdapter('pancake-v2', pancakeLoader);
    registerLiquidityAdapter('uniswap-v3', uniswapLoader);

    await expect(loadLiquidityAdapter('pancake-v2')).resolves.toMatchObject({ dexType: 'pancake-v2' });

    expect(pancakeLoader).toHaveBeenCalledTimes(1);
    expect(pancakeLoader).toHaveBeenCalledWith(undefined);
    expect(uniswapLoader).not.toHaveBeenCalled();
  });

  it('passes chainId into registered loaders', async () => {
    const loader = vi.fn(async () => adapter('pancake-v3'));
    registerLiquidityAdapter('pancake-v3', loader);

    await expect(loadLiquidityAdapter('pancake-v3', 56)).resolves.toMatchObject({ dexType: 'pancake-v3' });

    expect(loader).toHaveBeenCalledWith(56);
  });

  it('loads chain-aware default Uniswap V2/V3 adapters for BNB Chain', async () => {
    await expect(loadLiquidityAdapter('uniswap-v2', 56)).resolves.toMatchObject({ dexType: 'uniswap-v2' });
    await expect(loadLiquidityAdapter('uniswap-v3', 56)).resolves.toMatchObject({ dexType: 'uniswap-v3' });
  });

  it('loads default FSTSwap V2 adapter', async () => {
    await expect(loadLiquidityAdapter('fstswap-v2', 56)).resolves.toMatchObject({ dexType: 'fstswap-v2' });
  });

  it('throws when an adapter is not registered', async () => {
    unregisterLiquidityAdapter('pancake-v3');

    await expect(loadLiquidityAdapter('pancake-v3')).rejects.toThrow('not registered');
  });

  it('can unregister a dexType adapter', async () => {
    registerLiquidityAdapter('uniswap-v2', async () => adapter('uniswap-v2'));
    unregisterLiquidityAdapter('uniswap-v2');

    await expect(loadLiquidityAdapter('uniswap-v2')).rejects.toThrow('not registered');
  });
});
