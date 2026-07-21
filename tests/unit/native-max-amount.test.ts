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
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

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
      balance: '0.003001019',
      decimals: 18,
      gasPriceWei: '50000000',
      mode: 'routefi',
      profileKey,
    });

    expect(result.gasLimit).toBe(NATIVE_MAX_GAS_LIMIT_BY_MODE.routefi);
    expect(result.gasReserveWei).toBe(40_000_000_000_000n);
    expect(result.amount).toBe('0.002961019');
    expect(result.spendableWei + result.gasReserveWei).toBe(3_001_019_000_000_000n);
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
      quoteResult: {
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
});
