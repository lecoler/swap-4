import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import { FeeMode } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { buildRouteFiAmountRefreshPlan } from '../../src/ecosystems/evm/features/swap/modes/routefi/routefi-amount-refresh';

function token(symbol: string, address: string): Token {
  return {
    chainId: 56,
    address: address as `0x${string}`,
    symbol,
    name: symbol,
    decimals: 18,
  };
}

const bnb = token('BNB', ZERO_ADDRESS);
const usdt = token('USDT', '0x55d398326f99059ff775485246999027b3197955');

describe('routefi amount refresh', () => {
  it('builds a quote-only RouteFi refresh plan', () => {
    const plan = buildRouteFiAmountRefreshPlan({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: usdt,
      payAmount: '1',
      receiveAmount: '',
      quoteSide: 'exactIn',
      slippageBps: 100,
      feeMode: 'FROM_OUTPUT',
      feeConfigVersion: 'test',
    });

    expect(plan.items.map((item) => item.id)).toEqual(['routefi.quote']);
    expect(plan.items.some((item) => item.id === 'handler.price')).toBe(false);
    expect(plan.items.some((item) => item.id.toLowerCase().includes('allowance'))).toBe(false);
    expect(plan.items.some((item) => item.id.startsWith('balance.'))).toBe(false);
    const quoteItem = plan.items.find((item) => item.id === 'routefi.quote');
    expect(quoteItem).toBeDefined();
    const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: quoteItem!.callData });
    expect(decoded.args?.[0]).toMatchObject({ feeMode: FeeMode.FROM_OUTPUT });
  });

  it('quotes the gross target with market-only slippage for compensated Exact Output', () => {
    const plan = buildRouteFiAmountRefreshPlan({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: usdt,
      payAmount: '',
      receiveAmount: '300',
      quoteSide: 'exactOut',
      slippageBps: 100,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: 'test',
      exactOutTaxBps: 280,
    });

    const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: plan.items[0].callData });
    expect(decoded.functionName).toBe('quoteBestExactOutput');
    expect(decoded.args?.[0]).toMatchObject({
      amountIn: 0n,
      amountOut: 308641975308641975309n,
    });
    expect(decoded.args?.[1]).toBe(100);
  });
});
