import { describe, expect, it } from 'vitest';
import { buildFinalQuoteForSource } from '../../src/ecosystems/evm/features/swap/page/swap-final-quote-runtime';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';

describe('final quote source boundary', () => {
  it.each(['fourmeme', 'flap', 'openfour', 'cheese'] as const)(
    'rejects a retired %s quote before building any transaction', async (sourceId) => {
      const [inputToken, outputToken] = getCommonTokens(56);
      await expect(buildFinalQuoteForSource({
        chainId: 56, inputToken: inputToken!, outputToken: outputToken!,
        account: '0x1111111111111111111111111111111111111111',
        approvalMode: 'unlimited',
        quote: { sourceId, requestKey: 'stale', routeLabel: sourceId, routeTokens: [],
          raw: { executionProvider: 'bsc-internal-aggregator-v1' } },
      })).rejects.toThrow('Unsupported quote source');
    },
  );
});
