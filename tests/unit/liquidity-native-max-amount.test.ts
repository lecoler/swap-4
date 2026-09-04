import { describe, expect, it } from 'vitest';
import {
  LIQUIDITY_NATIVE_MAX_GAS_LIMIT,
  resolveLiquidityNativeMaxAmount,
} from '../../src/ecosystems/evm/features/liquidity/native-max-amount';

describe('liquidity native MAX amount', () => {
  it('reserves V2 gas before filling the native-token amount', () => {
    const result = resolveLiquidityNativeMaxAmount({
      balance: '1.123456789987654321',
      decimals: 18,
      gasPriceWei: '5000000000',
      mode: 'v2',
    });

    expect(result.gasReserveWei).toBe(LIQUIDITY_NATIVE_MAX_GAS_LIMIT.v2 * 5_000_000_000n);
    expect(result.amount).toBe('1.120956789');
  });

  it('uses the larger PositionManager budget for V3 native liquidity', () => {
    const result = resolveLiquidityNativeMaxAmount({
      balance: '1',
      decimals: 18,
      gasPriceWei: '5000000000',
      mode: 'v3',
    });

    expect(result.gasReserveWei).toBe(LIQUIDITY_NATIVE_MAX_GAS_LIMIT.v3 * 5_000_000_000n);
    expect(result.amount).toBe('0.9925');
  });

  it('returns no spendable amount when the balance cannot cover gas', () => {
    expect(resolveLiquidityNativeMaxAmount({
      balance: '0.001',
      decimals: 18,
      gasPriceWei: '5000000000',
      mode: 'v2',
    }).amount).toBe('');
  });
});
