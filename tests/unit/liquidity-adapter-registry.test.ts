import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearLiquidityAdapterRegistry,
  loadLiquidityAdapter,
  registerLiquidityAdapter,
  unregisterLiquidityAdapter,
} from '../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter-registry';
import type { LiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import { PGP_CANDIDATE_REGISTRATION } from '../../src/ecosystems/evm/config/profiles/pgp/candidate-registration';
import { PGP_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/pgp/liquidity';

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

  it('loads chain-aware default Uniswap V2/V3 adapters for Base', async () => {
    const v2 = await loadLiquidityAdapter('uniswap-v2', 8453);
    const v3 = await loadLiquidityAdapter('uniswap-v3', 8453);

    expect(v2).toMatchObject({ dexType: 'uniswap-v2' });
    expect(v3).toMatchObject({ dexType: 'uniswap-v3' });
  });

  it('requires an explicit chain for chain-aware Uniswap adapters', async () => {
    await expect(loadLiquidityAdapter('uniswap-v2')).rejects.toThrow('Chain ID is required');
    await expect(loadLiquidityAdapter('uniswap-v3')).rejects.toThrow('Chain ID is required');
  });

  it('loads default FSTSwap V2 adapter', async () => {
    await expect(loadLiquidityAdapter('fstswap-v2', 56)).resolves.toMatchObject({ dexType: 'fstswap-v2' });
  });

  it('maps PGPSwap V2 to the shared V2 adapter', async () => {
    installEvmChainProfilesForTest(PGP_CANDIDATE_REGISTRATION, {
      liquidity: PGP_LIQUIDITY_PROFILE,
    });
    await expect(loadLiquidityAdapter('pgpswap-v2', 860621)).resolves.toMatchObject({
      dexType: 'pgpswap-v2',
    });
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
