import { describe, expect, it } from 'vitest';
import { applyGasOverridesToTx, resolveGasPriceWei, resolveGasSpeedOverrides } from '../../src/ecosystems/evm/domains/wallet/gas-overrides';
import type { LiquidityTxPlan } from '../../src/ecosystems/evm/features/liquidity/types';
import type { TxPayload } from '../../src/ecosystems/evm/domains/routefi/types';

describe('gas overrides', () => {
  it('resolves fixed gas speed to wei gasPrice', () => {
    expect(resolveGasSpeedOverrides({ chainId: 56, selectedGasSpeed: 'standard' })).toEqual({
      gasPrice: '5000000000',
    });
  });

  it('resolves Base fixed gas speeds and rejects unavailable lowest', () => {
    expect(resolveGasSpeedOverrides({ chainId: 8453, selectedGasSpeed: 'standard' })).toEqual({
      gasPrice: '10000000',
    });
    expect(resolveGasSpeedOverrides({ chainId: 8453, selectedGasSpeed: 'instant' })).toEqual({
      gasPrice: '500000000',
    });
    expect(resolveGasSpeedOverrides({ chainId: 8453, selectedGasSpeed: 'lowest' })).toEqual({});
  });

  it('uses queried default gas price when default speed is selected', () => {
    expect(resolveGasSpeedOverrides({ chainId: 56, selectedGasSpeed: 'default', defaultGasPriceWei: '100000000' })).toEqual({
      gasPrice: '100000000',
    });
  });

  it('omits gas override when default query failed', () => {
    expect(resolveGasSpeedOverrides({ chainId: 56, selectedGasSpeed: 'default' })).toEqual({});
  });

  it('exposes explicit RouteFi gas-price readiness', () => {
    expect(resolveGasPriceWei({ chainId: 56, selectedGasSpeed: 'default' })).toBeUndefined();
    expect(resolveGasPriceWei({ chainId: 56, selectedGasSpeed: 'standard' })).toBe('5000000000');
  });

  it('overrides existing fee fields without mixing legacy and EIP-1559 fees', () => {
    const tx: TxPayload = {
      to: '0x2222222222222222222222222222222222222222',
      data: '0x1234',
      gasPrice: '1',
      maxFeePerGas: '2',
      maxPriorityFeePerGas: '3',
    };

    expect(applyGasOverridesToTx(tx, { gasPrice: '5000000000' })).toEqual({
      to: tx.to,
      data: tx.data,
      gasPrice: '5000000000',
    });
  });

  it('keeps transaction unchanged when no override is available', () => {
    const tx: TxPayload = {
      to: '0x2222222222222222222222222222222222222222',
      data: '0x1234',
      gasPrice: '1',
    };

    expect(applyGasOverridesToTx(tx, {})).toBe(tx);
  });

  it('can apply overrides to liquidity transaction plans', () => {
    const tx: LiquidityTxPlan = {
      to: '0x3333333333333333333333333333333333333333',
      data: '0xabcd',
      value: 1n,
      description: 'add liquidity',
      maxFeePerGas: '2',
    };

    expect(applyGasOverridesToTx(tx, { gasPrice: '6000000000' })).toEqual({
      to: tx.to,
      data: tx.data,
      value: 1n,
      description: 'add liquidity',
      gasPrice: '6000000000',
    });
  });
});
