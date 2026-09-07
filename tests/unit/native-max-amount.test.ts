import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildNativeMaxGasProfileKey,
  clearNativeMaxGasBudgetForTests,
  NATIVE_MAX_GAS_LIMIT_BY_MODE,
  recordNativeMaxObservedGasLimit,
  resolveNativeMaxAmount,
  resolveNativeMaxGasLimit,
} from '../../src/ecosystems/evm/features/swap/core/native-max-amount';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const bnb: Token = {
  chainId: 56,
  address: ZERO_ADDRESS,
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'TOKEN',
  name: 'Token',
  decimals: 18,
};

describe('native MAX amount', () => {
  beforeEach(() => clearNativeMaxGasBudgetForTests());

  it('subtracts the RouteFi gas budget from the native balance', () => {
    const profileKey = buildNativeMaxGasProfileKey({
      chainId: 56,
      mode: 'routefi',
      tokenIn: bnb,
      tokenOut: token,
    });
    const result = resolveNativeMaxAmount({
      balance: '0.003001019987654321',
      decimals: 18,
      gasPriceWei: '50000000',
      mode: 'routefi',
      profileKey,
    });

    expect(result.gasLimit).toBe(NATIVE_MAX_GAS_LIMIT_BY_MODE.routefi);
    expect(result.gasReserveWei).toBe(125_000_000_000_000n);
    expect(result.amount).toBe('0.00287601998');
    expect(result.spendableWei + result.gasReserveWei).toBe(3_001_019_987_654_321n);
  });

  it('covers the buffered gas observed on a high-tax two-hop RouteFi buy', () => {
    const balanceWei = 3_098_250_000_000_000n;
    const gasPriceWei = 50_000_000n;
    const bufferedGasLimit = 1_672_625n;
    const profileKey = buildNativeMaxGasProfileKey({
      chainId: 56,
      mode: 'routefi',
      tokenIn: bnb,
      tokenOut: token,
    });
    const result = resolveNativeMaxAmount({
      balance: '0.00309825',
      decimals: 18,
      gasPriceWei: gasPriceWei.toString(),
      mode: 'routefi',
      profileKey,
    });

    expect(result.amount).toBe('0.00297325');
    expect(result.spendableWei + bufferedGasLimit * gasPriceWei).toBeLessThanOrEqual(balanceWei);
  });

  it('returns no spendable amount when gas consumes the native balance', () => {
    const profileKey = buildNativeMaxGasProfileKey({
      chainId: 56,
      mode: 'routefi',
      tokenIn: bnb,
      tokenOut: token,
    });
    const result = resolveNativeMaxAmount({
      balance: '0.003',
      decimals: 18,
      gasPriceWei: '5000000000',
      mode: 'routefi',
      profileKey,
    });

    expect(result.amount).toBe('');
    expect(result.spendableWei).toBe(0n);
  });

  it('reuses a route-specific observed gas limit with headroom', () => {
    const profileKey = buildNativeMaxGasProfileKey({
      chainId: 56,
      mode: 'routefi',
      tokenIn: bnb,
      tokenOut: token,
      quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
        sourceId: 'routefi',
        requestKey: 'quote',
        routeLabel: 'route',
        routeTokens: [bnb.address, token.address],
        raw: { quote: { route: { routeHash: `0x${'2'.repeat(64)}` } } },
      },
    });

    recordNativeMaxObservedGasLimit({ profileKey, gasLimit: 300_000n });

    expect(resolveNativeMaxGasLimit('routefi', profileKey)).toBe(330_000n);
  });

  it('keeps a 900k Cheese floor and only raises it for larger observations', () => {
    const profileKey = buildNativeMaxGasProfileKey({
      chainId: 56,
      mode: 'cheese',
      tokenIn: bnb,
      tokenOut: token,
    });

    recordNativeMaxObservedGasLimit({ profileKey, gasLimit: 300_000n });
    expect(resolveNativeMaxGasLimit('cheese', profileKey)).toBe(900_000n);
    recordNativeMaxObservedGasLimit({ profileKey, gasLimit: 1_000_000n });
    expect(resolveNativeMaxGasLimit('cheese', profileKey)).toBe(1_100_000n);
  });
});
