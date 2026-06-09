import { describe, expect, it } from 'vitest';
import { getLiquidityDexConfig } from '../liquidity/config/dex-config';
import { getAddLiquidityButtonState, getLiquidityActionFlags } from '../liquidity/liquidity-page-helpers';
import type { Token } from '../routefi/types';

const tokenA: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'AAA',
  name: 'Token AAA',
  decimals: 18,
};

const tokenB: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'BBB',
  name: 'Token BBB',
  decimals: 18,
};

const labels = {
  selectToken: 'select token',
  inputAmount: 'input amount',
  invalidAmount: 'invalid amount',
  connectWallet: 'connect wallet',
  insufficientBalance: 'insufficient balance',
  checkingPair: 'checking pair',
  unavailable: 'unavailable',
  initialPriceRequired: 'initial price required',
  addNewLiquidity: 'add new liquidity',
  addLiquidity: 'add liquidity',
};

describe('liquidity page helpers', () => {
  it('builds action flags for missing V2 and V4 Bin pools', () => {
    const v2Config = getLiquidityDexConfig(56, 'pancake-v2');
    const v2Flags = getLiquidityActionFlags({
      selectedConfig: v2Config,
      dexType: 'pancake-v2',
      tokenA,
      tokenB,
      poolStatus: 'missing',
    });

    expect(v2Flags.canBuildV2Action).toBe(true);
    expect(v2Flags.canAddLiquidity).toBe(true);
    expect(v2Flags.v2PoolNeedsInitialization).toBe(true);
    expect(v2Flags.canBuildClRangeAction).toBe(false);

    const v4Config = getLiquidityDexConfig(56, 'pancake-v4');
    const binTier = v4Config?.feeTiers?.find((tier) => tier.poolKind === 'Bin');
    const binFlags = getLiquidityActionFlags({
      selectedConfig: v4Config,
      selectedFeeTier: binTier,
      dexType: 'pancake-v4',
      tokenA,
      tokenB,
      poolStatus: 'missing',
    });

    expect(binFlags.canBuildV4Action).toBe(true);
    expect(binFlags.canBuildBinAction).toBe(true);
    expect(binFlags.canBuildV4ClAction).toBe(false);
    expect(binFlags.v4PoolNeedsInitialization).toBe(true);
  });

  it('keeps action flags disabled until a token pair and dex are selected', () => {
    const v3Config = getLiquidityDexConfig(56, 'pancake-v3');
    const flags = getLiquidityActionFlags({
      selectedConfig: v3Config,
      dexType: 'pancake-v3',
      tokenA,
      poolStatus: 'exists',
    });

    expect(flags.canBuildV3Action).toBe(false);
    expect(flags.canAddLiquidity).toBe(false);
    expect(flags.canManageLiquidity).toBe(false);
  });

  it('orders add liquidity button guards before enabling submission', () => {
    expect(
      getAddLiquidityButtonState({
        dexType: '',
        hasLiquidityAmounts: false,
        hasValidLiquidityAmounts: false,
        hasWallet: false,
        hasInsufficientLiquidityBalance: false,
        isPoolLoading: false,
        canAddLiquidity: false,
        missingInitialPrice: false,
        labels,
      }),
    ).toEqual({ disabled: true, label: labels.selectToken });

    expect(
      getAddLiquidityButtonState({
        tokenA,
        tokenB,
        dexType: 'pancake-v3',
        hasLiquidityAmounts: true,
        hasValidLiquidityAmounts: true,
        hasWallet: true,
        hasInsufficientLiquidityBalance: false,
        isPoolLoading: false,
        canAddLiquidity: true,
        missingInitialPrice: true,
        labels,
      }),
    ).toEqual({ disabled: true, label: labels.initialPriceRequired });

    expect(
      getAddLiquidityButtonState({
        tokenA,
        tokenB,
        dexType: 'pancake-v3',
        hasLiquidityAmounts: true,
        hasValidLiquidityAmounts: true,
        hasWallet: true,
        hasInsufficientLiquidityBalance: false,
        isPoolLoading: false,
        canAddLiquidity: true,
        missingInitialPrice: false,
        poolStatus: 'missing',
        labels,
      }),
    ).toEqual({ disabled: false, label: labels.addNewLiquidity });
  });
});
