import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getCheeseContracts } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-contracts';
import { cheeseQuoteAbi } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-quote-abi';
import type { CheeseRawQuote, CheeseRuntime } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-quote-model';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  buildCheeseAmountRefreshPlan,
  buildCheeseInitContextFromAggregate,
  buildCheeseInitPlan,
  buildCheeseQuoteResultFromAggregate,
} from '../../src/ecosystems/evm/features/swap/modes/cheese/cheese-mode';

const mainToken: Token = {
  chainId: 56,
  address: '0x6977804F1B60068Fd2F575BfD647a90739c36666',
  symbol: 'CHEESE',
  decimals: 18,
};
const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const usdc: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'USDC',
  decimals: 6,
};
const fundManager = '0x2222222222222222222222222222222222222222' as const;

function pool(quoteToken = ZERO_ADDRESS, tokenType = 0, state = 0) {
  return {
    index: 7n,
    owner: '0x3333333333333333333333333333333333333333',
    token: mainToken.address,
    quoteToken,
    fundManager,
    router: '0x4444444444444444444444444444444444444444',
    initialBase: 1_000n,
    initialQuote: 100n,
    totalSellingBase: 700n,
    reserveBase: 800n,
    reserveQuote: 350n,
    state,
    listedAt: 123n,
    tokenType,
    vault: ZERO_ADDRESS,
    vaultFactory: ZERO_ADDRESS,
    poolDetails: '{}',
  };
}

function match(quoteToken = ZERO_ADDRESS, isSell = false): InternalPoolMatch {
  return {
    kind: 'cheese',
    mainTokenAddress: mainToken.address,
    raisedTokenAddress: quoteToken as `0x${string}`,
    isSell,
  };
}

function runtime(quoteToken = ZERO_ADDRESS, tokenType = 0): CheeseRuntime {
  return buildCheeseInitContextFromAggregate({
    match: match(quoteToken),
    values: { 'cheese.pool': pool(quoteToken, tokenType) },
  }).runtime;
}

function context(raisedToken: Token, isSell = false): QuoteRequestContext {
  return {
    chainId: 56,
    inputToken: isSell ? mainToken : raisedToken,
    outputToken: isSell ? raisedToken : mainToken,
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 50,
    feeMode: 'FROM_INPUT',
  };
}

describe('Cheese mode', () => {
  it('builds init with pool state and input-token allowance to PoolManager', () => {
    const plan = buildCheeseInitPlan({
      chainId: 56,
      match: match(usdc.address),
      owner: '0x5555555555555555555555555555555555555555',
      inputTokenAddress: usdc.address,
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'cheese.pool',
      `allowance.${usdc.address}.${getCheeseContracts(56)?.contract.toLowerCase()}`,
    ]);
  });

  it('uses one exact-input amount plan and only reads optional taxes for tax tokens', () => {
    const taxPlan = buildCheeseAmountRefreshPlan({
      chainId: 56,
      match: match(usdc.address),
      runtime: runtime(usdc.address, 3),
      inputAmount: 1_000_000n,
    });
    expect(taxPlan.items.map((item) => item.id)).toEqual([
      'cheese.pool',
      'cheese.quoteExactInput',
      'cheese.progressBps',
      'cheese.graduationQuote',
      'cheese.buyTaxBps',
      'cheese.sellTaxBps',
    ]);
    expect(taxPlan.items.slice(0, 4).every((item) => item.allowFailure === false)).toBe(true);
    expect(taxPlan.items.slice(4).every((item) => item.allowFailure === true)).toBe(true);

    const quoteCall = decodeFunctionData({ abi: cheeseQuoteAbi, data: taxPlan.items[1].callData });
    expect(quoteCall.functionName).toBe('quoteBuyBondingCurve');
    expect(quoteCall.args).toEqual([fundManager, 1_000_000n]);

    const noTaxPlan = buildCheeseAmountRefreshPlan({
      chainId: 56,
      match: match(),
      runtime: runtime(),
      inputAmount: 1n,
    });
    expect(noTaxPlan.items).toHaveLength(4);
  });

  it('keeps a non-tax Cheese template as confirmed zero tax for automatic slippage', () => {
    const quote = buildCheeseQuoteResultFromAggregate({
      context: context(bnb),
      requestKey: 'cheese-zero-tax-buy',
      match: match(),
      raisedToken: bnb,
      runtime: runtime(),
      values: {
        'cheese.pool': pool(),
        'cheese.quoteExactInput': 1_000n,
        'cheese.progressBps': 4_500n,
        'cheese.graduationQuote': 1_000n,
      },
    });

    expect(quote.internalDetails).toMatchObject({
      kind: 'cheese',
      taxRateText: undefined,
      autoSlippageTaxRateText: '0',
      buyTaxBps: 0,
      sellTaxBps: 0,
      transferTaxBps: 0,
    });
  });

  it('maps official quote and pool fields into the shared internal details without deducting tax twice', () => {
    const quote = buildCheeseQuoteResultFromAggregate({
      context: context(usdc),
      requestKey: 'cheese-buy',
      match: match(usdc.address),
      raisedToken: usdc,
      runtime: runtime(usdc.address, 3),
      values: {
        'cheese.pool': pool(usdc.address, 3),
        'cheese.quoteExactInput': 1_000n,
        'cheese.progressBps': 4_500n,
        'cheese.graduationQuote': 1_000n,
        'cheese.buyTaxBps': 100n,
        'cheese.sellTaxBps': 200n,
      },
    });

    expect(quote.outputAmount).toBe('1000');
    expect(quote.minReceiveAmount).toBe('995');
    expect((quote.raw as CheeseRawQuote).inputAmount).toBe(1_000_000n);
    expect(quote.internalDetails).toMatchObject({
      kind: 'cheese',
      status: 0,
      launchTime: 123,
      taxRateText: '1',
      buyTaxBps: 100,
      sellTaxBps: 200,
      progressRate: 45,
      availableAmount: '500',
      raisedAmount: '250',
      saleRaisedAmount: '1000',
      raisedSymbol: 'USDC',
      raisedTokenAddress: usdc.address,
    });
  });

  it('uses the directional 2% sell tax and hides zero or unavailable optional taxes', () => {
    const build = (buyTaxBps?: bigint, sellTaxBps?: bigint) => buildCheeseQuoteResultFromAggregate({
      context: context(usdc, true),
      requestKey: 'cheese-sell-tax',
      match: match(usdc.address, true),
      raisedToken: usdc,
      runtime: runtime(usdc.address, 3),
      values: {
        'cheese.pool': pool(usdc.address, 3),
        'cheese.quoteExactInput': 1_000n,
        'cheese.progressBps': 4_500n,
        'cheese.graduationQuote': 1_000n,
        'cheese.buyTaxBps': buyTaxBps,
        'cheese.sellTaxBps': sellTaxBps,
      },
    });

    expect(build(100n, 200n).internalDetails?.taxRateText).toBe('2');
    expect(build(0n, 0n).internalDetails?.taxRateText).toBeUndefined();
    expect(build().internalDetails?.taxRateText).toBeUndefined();
  });

  it('rejects a changed fund manager, quote token, or launched state', () => {
    const base = {
      context: context(bnb),
      requestKey: 'drift',
      match: match(),
      raisedToken: bnb,
      runtime: runtime(),
      values: {
        'cheese.quoteExactInput': 1n,
        'cheese.progressBps': 1n,
        'cheese.graduationQuote': 1n,
      },
    };
    expect(() => buildCheeseQuoteResultFromAggregate({
      ...base,
      values: { ...base.values, 'cheese.pool': { ...pool(), fundManager: usdc.address } },
    })).toThrow('CHEESE_POOL_CHANGED');
    expect(() => buildCheeseQuoteResultFromAggregate({
      ...base,
      values: { ...base.values, 'cheese.pool': { ...pool(), quoteToken: usdc.address } },
    })).toThrow('CHEESE_POOL_CHANGED');
    expect(() => buildCheeseQuoteResultFromAggregate({
      ...base,
      values: { ...base.values, 'cheese.pool': pool(ZERO_ADDRESS, 0, 1) },
    })).toThrow('CHEESE_POOL_CHANGED');
  });
});
