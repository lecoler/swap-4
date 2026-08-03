import { describe, expect, it } from 'vitest';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { getFourMemeContracts } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts';
import {
  buildFourMemeAmountRefreshPlan,
  buildFourMemeInitPlan,
  buildFourMemeQuoteResultFromAggregate,
} from '../../src/ecosystems/evm/features/swap/modes/fourmeme/fourmeme-mode';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const match: InternalPoolMatch = {
  kind: 'fourmeme',
  mainTokenAddress: '0x13d6bbb894cb90d9f0968b619abf7fbe3f8c4444',
  raisedTokenAddress: '0x0000000000000000000000000000000000000000',
  isSell: false,
};

describe('fourmeme mode', () => {
  it('builds init aggregate3 with _tokenInfos and optional allowance', () => {
    const plan = buildFourMemeInitPlan({
      chainId: 56,
      match,
      owner: '0x1111111111111111111111111111111111111111',
      inputTokenAddress: '0x2222222222222222222222222222222222222222',
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'fourmeme.tokenInfo',
      `allowance.0x2222222222222222222222222222222222222222.${getFourMemeContracts(56)?.contract.toLowerCase()}`,
    ]);
  });

  it('builds sell exactOut refresh with token info and optional directional tax reads', () => {
    const plan = buildFourMemeAmountRefreshPlan({
      chainId: 56,
      match: { ...match, isSell: true },
      quoteSide: 'exactOut',
      inputAmount: 0n,
      outputAmount: 100n,
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'fourmeme.tokenInfo',
      'fourmeme.buyTaxRate',
      'fourmeme.sellTaxRate',
    ]);
    expect(plan.items.slice(1).every((item) => item.allowFailure)).toBe(true);
  });

  it('builds buy exactIn refresh with quote and optional directional tax reads', () => {
    const plan = buildFourMemeAmountRefreshPlan({
      chainId: 56,
      match,
      quoteSide: 'exactIn',
      inputAmount: 100n,
      outputAmount: 0n,
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'fourmeme.tokenInfo',
      'fourmeme.tryBuy',
      'fourmeme.buyTaxRate',
      'fourmeme.sellTaxRate',
    ]);
  });

  it('includes contract-read token8 taxes in the FourMeme quote details', () => {
    const raisedToken: Token = {
      chainId: 56,
      address: '0x0000000000000000000000000000000000000000',
      symbol: 'BNB',
      name: 'BNB',
      decimals: 18,
    };
    const mainToken: Token = {
      chainId: 56,
      address: match.mainTokenAddress,
      symbol: 'FOUR',
      name: 'Four Token',
      decimals: 18,
    };
    const context: QuoteRequestContext = {
      chainId: 56,
      inputToken: raisedToken,
      outputToken: mainToken,
      payAmount: '1',
      receiveAmount: '',
      quoteSide: 'exactIn',
      slippageBps: 50,
      feeMode: 'FROM_INPUT',
    };
    const tokenInfo = [
      '0x0000000000000000000000000000000000000000',
      raisedToken.address,
      8n << 10n,
      0n,
      1000n,
      100n,
      0n,
      500n,
      10n,
      1n,
      0n,
      0n,
      0n,
    ] as const;

    const quote = buildFourMemeQuoteResultFromAggregate({
      context,
      requestKey: 'four-tax',
      match,
      raisedToken,
      values: {
        'fourmeme.tokenInfo': tokenInfo,
        'fourmeme.tryBuy': [
          getFourMemeContracts(56)?.contract,
          raisedToken.address,
          10n * 10n ** 18n,
          0n,
          0n,
          1n * 10n ** 18n,
          0n,
          1n * 10n ** 18n,
        ],
        'fourmeme.buyTaxRate': 1n,
        'fourmeme.sellTaxRate': 5n,
      },
    });

    expect(quote.internalDetails).toMatchObject({
      taxRateText: '1',
      buyTaxBps: 100,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
  });
});
