import { describe, expect, it } from 'vitest';
import { getChain, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';
import { getEvmSwapEngine, isUnifiedSwapRuntime } from '../../src/ecosystems/evm/domains/unified/core/chain-engine';
import { createDefaultQuoteSourceRegistry } from '../../src/ecosystems/evm/features/swap/modes/default-quote-source-registry';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { swapFeatureProfilesForChain } from '../../src/ecosystems/evm/feature-gates';
import { resolveSelectionMode, isStandardOnchainSwapMode, standardSwapModeForChain } from '../../src/ecosystems/evm/features/swap/orchestration/local-selection';
import { isAllowedStoredSwapPair } from '../../src/ecosystems/evm/features/swap/core/swap-token-pair-policy';

function context(chainId: number): QuoteRequestContext {
  const tokens = getCommonTokens(chainId);
  const inputToken = tokens.find((token) => token.address === ZERO_ADDRESS)!;
  const outputToken = tokens.find((token) => token.address !== ZERO_ADDRESS
    && token.address.toLowerCase() !== getChain(chainId).wrappedNative?.address.toLowerCase())!;
  return {
    chainId, inputToken, outputToken, payAmount: '1', receiveAmount: '',
    quoteSide: 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT',
  };
}

describe('production swap engines (without engine mocks)', () => {
  it('uses Unified exclusively for BSC ordinary swaps in the default test environment', async () => {
    expect(getEvmSwapEngine(56)).toBe('unified');
    expect(isUnifiedSwapRuntime(56)).toBe(true);
    expect(swapFeatureProfilesForChain(56)).toContain('unified');
    expect(swapFeatureProfilesForChain(56)).not.toContain('routeFi');
    const supported = await createDefaultQuoteSourceRegistry().listSupported(context(56));
    expect(supported.map((source) => source.id)).toEqual(['unified-v7']);
  });

  it.each([1, 8453, 42161, 860621, 196])('uses RouteFi for ordinary swaps on chain %s', async (chainId) => {
    expect(isUnifiedSwapRuntime(chainId)).toBe(false);
    expect(swapFeatureProfilesForChain(chainId)).toContain('routeFi');
    const supported = await createDefaultQuoteSourceRegistry().listSupported(context(chainId));
    expect(supported.map((source) => source.id)).toEqual(['routefi']);
  });

  it('uses the deployed aggregator exclusively for Robinhood ordinary swaps', async () => {
    const request = context(4663);
    const mode = resolveSelectionMode({ chainId: 4663, local: {}, tokenIn: request.inputToken, tokenOut: request.outputToken, poolKinds: {} });
    expect(mode).toBe('swap-aggregator');
    expect(standardSwapModeForChain(4663)).toBe(mode);
    expect(isStandardOnchainSwapMode(mode)).toBe(true);
    expect(isAllowedStoredSwapPair(4663, {
      first: { ...request.inputToken, address: '0x1111111111111111111111111111111111111111' },
      second: { ...request.outputToken, address: '0x2222222222222222222222222222222222222222' },
    })).toBe(true);
    for (const quoteSide of ['exactIn', 'exactOut'] as const) {
      const supported = await createDefaultQuoteSourceRegistry().listSupported({ ...context(4663), quoteSide });
      expect(supported.map((source) => source.id)).toEqual(['external:swap-aggregator']);
    }
  });

  it('retains native wrap priority on BSC', async () => {
    const request = context(56);
    request.outputToken = getCommonTokens(56).find((token) =>
      token.address.toLowerCase() === getChain(56).wrappedNative!.address.toLowerCase())!;
    await expect(createDefaultQuoteSourceRegistry().select(request)).resolves.toMatchObject({ id: 'native-wrap' });
  });
});
