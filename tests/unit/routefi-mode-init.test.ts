import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import { FeeMode } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { buildRouteFiModeInitPlan } from '../../src/ecosystems/evm/features/swap/modes/routefi/routefi-mode-init';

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
const meme = token('MEME', '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444');

describe('routefi mode init', () => {
  it('builds one aggregate plan for seed quote and direction-correct tax buy quote', () => {
    const plan = buildRouteFiModeInitPlan({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: meme,
      seedAmount: '0.01',
      slippageBps: 100,
      feeMode: 'FROM_OUTPUT',
      feeConfigVersion: 'test',
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'routefi.seedQuote',
      `handler.taxBuyQuote.${meme.address.toLowerCase()}`,
    ]);
    const seed = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: plan.items[0].callData });
    const buy = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: plan.items[1].callData });
    expect(seed.args?.[0]).toMatchObject({ feeMode: FeeMode.FROM_OUTPUT });
    expect(buy.args?.[0]).toMatchObject({ feeMode: FeeMode.FROM_INPUT });
  });

  it('omits tax buy quotes for common or native tokens', () => {
    const plan = buildRouteFiModeInitPlan({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: usdt,
      seedAmount: '0.01',
      slippageBps: 100,
      feeMode: 'FROM_OUTPUT',
      feeConfigVersion: 'test',
    });

    expect(plan.items.map((item) => item.id)).toEqual(['routefi.seedQuote']);
    expect(plan.items.some((item) => item.id.toLowerCase().includes('allowance'))).toBe(false);
  });
});
