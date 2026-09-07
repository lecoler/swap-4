import { describe, expect, it } from 'vitest';
import { getLiquidityDexConfig } from '../../src/ecosystems/evm/features/liquidity/config/dex-config';
import {
  formatPercentTokenAmount,
  formatPoolTradingFee,
  formatRawTokenAmount,
  getAddLiquidityButtonState,
  getDexVersionLabel,
  getLiquidityActionFlags,
  getRemoveLiquidityState,
} from '../../src/ecosystems/evm/features/liquidity/liquidity-page-helpers';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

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
  removeLiquidity: 'remove liquidity',
};

describe('liquidity page helpers', () => {
  it('uses FST as the visible label for FSTSwap V2 pool type', () => {
    expect(getDexVersionLabel('fstswap-v2')).toBe('FST');
    expect(getDexVersionLabel('pancake-v2')).toBe('V2');
    expect(getDexVersionLabel('pancake-v3')).toBe('V3');
  });

  it('formats the configured V2 pool trading fee without implying LP ownership', () => {
    expect(formatPoolTradingFee(30)).toBe('0.3%');
    expect(formatPoolTradingFee(undefined)).toBeUndefined();
  });

  it('formats liquidity token amounts without scientific notation or precision loss', () => {
    const zeroDecimalToken = { ...tokenA, decimals: 0 };

    expect(formatRawTokenAmount('39512331448026828847243', zeroDecimalToken)).toBe('39512331448026828847243');
    expect(formatPercentTokenAmount('79024662896053657694486', zeroDecimalToken, 5000)).toBe('39512331448026828847243');
  });

  it('builds action flags for missing V2 and V3 pools', () => {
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

    const v3Config = getLiquidityDexConfig(56, 'pancake-v3');
    const v3Flags = getLiquidityActionFlags({
      selectedConfig: v3Config,
      selectedFeeTier: v3Config?.feeTiers?.[0],
      dexType: 'pancake-v3',
      tokenA,
      tokenB,
      poolStatus: 'missing',
    });

    expect(v3Flags.canBuildV3Action).toBe(true);
    expect(v3Flags.canBuildClRangeAction).toBe(true);
    expect(v3Flags.v3PoolNeedsInitialization).toBe(true);
    expect(v3Flags.canAddLiquidity).toBe(true);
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

  it('requires a selected V3 position only for increase mode', () => {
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
        v3AddMode: 'increase',
        selectedPositionId: '',
        positionRequiredLabel: 'select existing position',
        labels,
      }),
    ).toEqual({ disabled: true, label: 'select existing position' });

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
        v3AddMode: 'mint',
        selectedPositionId: '',
        labels,
      }),
    ).toEqual({ disabled: false, label: labels.addLiquidity });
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
