import '../fixtures/legacy-bsc-profile';
import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { BSC_POOL_CLASSIFIER_V1_ABI } from '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-abi';
import { BSC_SELECTION_CAPABILITY } from '../../src/ecosystems/evm/features/swap/orchestration/chain-capabilities/bsc-selection-capability';
import { ROUTEFI_ONLY_SELECTION_CAPABILITY } from '../../src/ecosystems/evm/features/swap/orchestration/chain-capabilities/routefi-only-selection-capability';
import { buildSelectionReadPlan } from '../../src/ecosystems/evm/features/swap/orchestration/selection-read-items';

function token(symbol: string, address: string, overrides: Partial<Token> = {}): Token {
  return {
    chainId: 56,
    address: address as `0x${string}`,
    symbol,
    name: symbol,
    decimals: 18,
    ...overrides,
  };
}

const bnb = token('BNB', ZERO_ADDRESS);
const usdt = token('USDT', '0x55d398326f99059ff775485246999027b3197955');
const meme = token('MEME', '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444');

function buildSelection(chainId: number, tokens: readonly Token[]) {
  const capability = chainId === 56 ? BSC_SELECTION_CAPABILITY : ROUTEFI_ONLY_SELECTION_CAPABILITY;
  const poolPlan = capability.buildPoolSelectionPlan({
    chainId,
    tokens,
    skipPoolDetection: false,
  });
  return {
    poolPlan,
    ...buildSelectionReadPlan({
      chainId,
      owner: '0x1111111111111111111111111111111111111111',
      tokens,
      chainItems: poolPlan.items,
    }),
  };
}

describe('selection read items', () => {
  it('filters common and native tokens out of Handler detect and defaults them to routefi', () => {
    const selection = buildSelection(56, [bnb, usdt, meme]);

    expect(selection.poolPlan.defaultPoolKinds[ZERO_ADDRESS]).toBe('routefi');
    expect(selection.poolPlan.defaultPoolKinds[usdt.address.toLowerCase()]).toBe('routefi');
    const detect = selection.plan.items.find((item) => item.id === 'handler.detectTokenPoolTypes');
    expect(detect).toBeTruthy();
    const decoded = decodeFunctionData({ abi: BSC_POOL_CLASSIFIER_V1_ABI, data: detect?.callData ?? '0x' });
    expect(decoded.functionName).toBe('classifyTokens');
    expect((decoded.args[0] as readonly string[]).map((address: string) => address.toLowerCase())).toEqual([meme.address.toLowerCase()]);
  });

  it('omits Handler detect when every selected token is common or native', () => {
    const selection = buildSelection(56, [bnb, usdt]);

    expect(selection.plan.items.some((item) => item.id === 'handler.detectTokenPoolTypes')).toBe(false);
  });

  it('omits Handler detect for every token on a RouteFi-only chain', () => {
    const baseMeme = token('MEME', '0x2222222222222222222222222222222222222222', { chainId: 8453 });
    const selection = buildSelection(8453, [baseMeme]);

    expect(selection.poolPlan.detectTokens).toEqual([]);
    expect(selection.poolPlan.defaultPoolKinds[baseMeme.address.toLowerCase()]).toBe('routefi');
    expect(selection.plan.items.some((item) => item.id.startsWith('handler.'))).toBe(false);
  });

  it('includes balances but never allowance in selection items', () => {
    const selection = buildSelectionReadPlan({
      chainId: 56,
      owner: '0x1111111111111111111111111111111111111111',
      tokens: [bnb, meme],
    });

    expect(selection.plan.items.some((item) => item.id.startsWith('balance.'))).toBe(true);
    expect(selection.plan.items.some((item) => item.id.toLowerCase().includes('allowance'))).toBe(false);
  });

  it('adds metadata reads only for ERC20 tokens with missing metadata fields', () => {
    const missing = token('MISSING', '0x2222222222222222222222222222222222222222', { name: undefined, decimals: 18 });
    const selection = buildSelectionReadPlan({
      chainId: 56,
      owner: '0x1111111111111111111111111111111111111111',
      tokens: [bnb, usdt, missing],
    });

    expect(selection.plan.items.filter((item) => item.id.startsWith(`metadata.${missing.address.toLowerCase()}.`))).toHaveLength(3);
    expect(selection.plan.items.some((item) => item.id.startsWith(`metadata.${usdt.address.toLowerCase()}.`))).toBe(false);
    expect(selection.plan.items.some((item) => item.id.startsWith(`metadata.${ZERO_ADDRESS}.`))).toBe(false);
  });
});
