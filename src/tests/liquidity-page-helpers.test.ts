import { describe, expect, it } from 'vitest';
import { getLiquidityDexConfig } from '../liquidity/config/dex-config';
import { getAddLiquidityButtonState, getLiquidityActionFlags, getRemoveLiquidityState } from '../liquidity/liquidity-page-helpers';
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

const removeLabels = {
  selectToken: 'select token',
  connectWallet: 'connect wallet',
  checkingPair: 'checking pair',
  checkingPosition: 'checking position',
  unavailable: 'unavailable',
  removeNoPosition: 'no position',
  removeInvalidPercent: 'invalid percent',
  removeSelectPosition: 'select position',
  removeInputBinTokenIds: 'input bin token ids',
  removeLiquidity: 'remove liquidity',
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

  it('shows the add shortcut for an existing manageable pool without a position', () => {
    const state = getRemoveLiquidityState({
      tokenA,
      tokenB,
      dexType: 'pancake-v2',
      hasWallet: true,
      poolStatus: 'exists',
      canManageLiquidity: true,
      hasPosition: false,
      hasValidRemovePercent: true,
      labels: removeLabels,
    });

    expect(state.showAddLiquidityShortcut).toBe(true);
    expect(state.showRemoveLiquidityCard).toBe(false);
    expect(state.buttonState).toEqual({ disabled: true, label: removeLabels.removeNoPosition });
  });

  it('keeps the remove card visible for manual V4 position lookup flows', () => {
    const state = getRemoveLiquidityState({
      tokenA,
      tokenB,
      dexType: 'pancake-v4',
      hasWallet: true,
      poolStatus: 'exists',
      canManageLiquidity: true,
      canBuildV4ClAction: true,
      hasPosition: false,
      hasValidRemovePercent: true,
      labels: removeLabels,
    });

    expect(state.needsManualPositionLookup).toBe(true);
    expect(state.showAddLiquidityShortcut).toBe(false);
    expect(state.showRemoveLiquidityCard).toBe(true);
    expect(state.buttonState).toEqual({ disabled: true, label: removeLabels.removeNoPosition });
  });

  it('orders remove liquidity button guards before enabling submission', () => {
    expect(
      getRemoveLiquidityState({
        dexType: '',
        hasWallet: false,
        poolStatus: 'exists',
        canManageLiquidity: false,
        hasPosition: false,
        hasValidRemovePercent: false,
        labels: removeLabels,
      }).buttonState,
    ).toEqual({ disabled: true, label: removeLabels.selectToken });

    expect(
      getRemoveLiquidityState({
        tokenA,
        tokenB,
        dexType: 'pancake-v2',
        hasWallet: false,
        poolStatus: 'exists',
        canManageLiquidity: true,
        hasPosition: true,
        hasValidRemovePercent: true,
        labels: removeLabels,
      }).buttonState,
    ).toEqual({ disabled: true, label: removeLabels.connectWallet });

    expect(
      getRemoveLiquidityState({
        tokenA,
        tokenB,
        dexType: 'pancake-v2',
        hasWallet: true,
        isPoolLoading: true,
        poolStatus: 'exists',
        canManageLiquidity: true,
        hasPosition: true,
        hasValidRemovePercent: true,
        labels: removeLabels,
      }).buttonState,
    ).toEqual({ disabled: true, label: removeLabels.checkingPair });

    expect(
      getRemoveLiquidityState({
        tokenA,
        tokenB,
        dexType: 'pancake-v3',
        hasWallet: true,
        poolStatus: 'exists',
        canManageLiquidity: true,
        canBuildV3Action: true,
        hasPosition: true,
        hasValidRemovePercent: true,
        labels: removeLabels,
      }).buttonState,
    ).toEqual({ disabled: true, label: removeLabels.removeSelectPosition });

    expect(
      getRemoveLiquidityState({
        tokenA,
        tokenB,
        dexType: 'pancake-v4',
        hasWallet: true,
        poolStatus: 'exists',
        canManageLiquidity: true,
        canBuildPancakeV4Action: true,
        poolKind: 'Bin',
        selectedPositionId: '1',
        hasPosition: true,
        hasValidRemovePercent: true,
        labels: removeLabels,
      }).buttonState,
    ).toEqual({ disabled: true, label: removeLabels.removeInputBinTokenIds });

    expect(
      getRemoveLiquidityState({
        tokenA,
        tokenB,
        dexType: 'pancake-v2',
        hasWallet: true,
        poolStatus: 'exists',
        canManageLiquidity: true,
        hasPosition: true,
        hasValidRemovePercent: true,
        labels: removeLabels,
      }).buttonState,
    ).toEqual({ disabled: false, label: removeLabels.removeLiquidity });
  });
});
