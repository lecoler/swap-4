import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  calculateTradeExecutionPrice,
  resolveTradeExecutionPricePlan,
} from '../../src/ecosystems/evm/domains/history/trade-execution-price';

const usdt: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'USDT',
  decimals: 18,
};
const usdc: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'USDC',
  decimals: 18,
};
const target: Token = {
  chainId: 56,
  address: '0x3333333333333333333333333333333333333333',
  symbol: 'NVDAB',
  decimals: 18,
};
const other: Token = {
  chainId: 56,
  address: '0x4444444444444444444444444444444444444444',
  symbol: 'OTHER',
  decimals: 18,
};

describe('trade execution price', () => {
  it('classifies a reference-token payment as a buy and uses its confirmation-time USD price', () => {
    const plan = resolveTradeExecutionPricePlan({
      tokenIn: usdt,
      tokenOut: target,
      amountIn: '1',
      amountOut: '0.005033983',
      referenceTokenAddresses: [usdt.address],
    });

    expect(plan).toMatchObject({
      displayToken: target,
      referenceToken: usdt,
      side: 'buy',
    });
    expect(calculateTradeExecutionPrice(plan!, 0.998)).toEqual({
      tokenSymbol: 'NVDAB',
      side: 'buy',
      priceUsd: (1 * 0.998) / 0.005033983,
    });
  });

  it('classifies a target-token payment as a sell', () => {
    const plan = resolveTradeExecutionPricePlan({
      tokenIn: target,
      tokenOut: usdt,
      amountIn: '0.005',
      amountOut: '1',
      referenceTokenAddresses: [usdt.address],
    });

    expect(plan).toMatchObject({
      displayToken: target,
      referenceToken: usdt,
      side: 'sell',
    });
    const price = calculateTradeExecutionPrice(plan!, 1.001);
    expect(price).toMatchObject({ tokenSymbol: 'NVDAB', side: 'sell' });
    expect(price?.priceUsd).toBeCloseTo(200.2);
  });

  it('uses the output token and classifies the trade as a buy when both sides are reference tokens', () => {
    const plan = resolveTradeExecutionPricePlan({
      tokenIn: usdt,
      tokenOut: usdc,
      amountIn: '1',
      amountOut: '0.999',
      referenceTokenAddresses: [usdt.address, usdc.address],
    });

    expect(plan).toMatchObject({
      displayToken: usdc,
      referenceToken: usdt,
      side: 'buy',
    });
  });

  it('accepts an actual fundraising token as a reference token', () => {
    const plan = resolveTradeExecutionPricePlan({
      tokenIn: target,
      tokenOut: other,
      amountIn: '2',
      amountOut: '4',
      referenceTokenAddresses: [target.address],
    });

    expect(plan).toMatchObject({
      displayToken: other,
      referenceToken: target,
      side: 'buy',
    });
  });

  it('omits prices when neither side is a reference token or a numeric input is invalid', () => {
    expect(resolveTradeExecutionPricePlan({
      tokenIn: target,
      tokenOut: other,
      amountIn: '1',
      amountOut: '2',
      referenceTokenAddresses: [],
    })).toBeUndefined();

    const plan = resolveTradeExecutionPricePlan({
      tokenIn: usdt,
      tokenOut: target,
      amountIn: '1',
      amountOut: '0',
      referenceTokenAddresses: [usdt.address],
    });
    expect(calculateTradeExecutionPrice(plan!, 1)).toBeUndefined();
    expect(calculateTradeExecutionPrice({ ...plan!, displayAmount: '1' }, Number.NaN)).toBeUndefined();
  });
});
