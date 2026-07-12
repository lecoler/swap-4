import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { HandlerPoolKind } from '../../src/ecosystems/evm/domains/handler/handler-types';
import { QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import { FeeMode } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { buildRouteFiAmountRefreshPlans } from '../../src/ecosystems/evm/features/swap/modes/routefi/routefi-amount-refresh';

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
  it('builds independent RouteFi quote and Handler price aggregate plans', () => {
    const poolKinds: Record<string, HandlerPoolKind> = {
      [bnb.address.toLowerCase()]: 'routefi',
      [usdt.address.toLowerCase()]: 'routefi',
    };
    const plans = buildRouteFiAmountRefreshPlans({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: usdt,
      payAmount: '1',
      receiveAmount: '',
      quoteSide: 'exactIn',
      slippageBps: 100,
      feeMode: 'FROM_OUTPUT',
      feeConfigVersion: 'test',
      poolKinds,
    });

    expect(plans.quote.items.map((item) => item.id)).toEqual(['routefi.quote']);
    expect(plans.price.items.map((item) => item.id)).toEqual(['handler.price']);
    const allItems = [...plans.quote.items, ...plans.price.items];
    expect(allItems.some((item) => item.id.toLowerCase().includes('allowance'))).toBe(false);
    expect(allItems.some((item) => item.id.startsWith('balance.'))).toBe(false);
    const quoteItem = plans.quote.items.find((item) => item.id === 'routefi.quote');
    expect(quoteItem).toBeDefined();
    const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: quoteItem!.callData });
    expect(decoded.args?.[0]).toMatchObject({ feeMode: FeeMode.FROM_OUTPUT });
  });
});
