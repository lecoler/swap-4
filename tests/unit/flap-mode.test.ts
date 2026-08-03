import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import type { InternalPoolMatch } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { getFlapContracts } from '../../src/ecosystems/evm/domains/quotes/internal/flap-contracts';
import { flapQuoteAbi } from '../../src/ecosystems/evm/domains/quotes/internal/flap-quote-abi';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  buildFlapAmountRefreshPlan,
  buildFlapInitPlan,
  buildFlapQuoteResultFromAggregate,
} from '../../src/ecosystems/evm/features/swap/modes/flap/flap-mode';

const match: InternalPoolMatch = {
  kind: 'flap',
  mainTokenAddress: '0xa0c9769fcaaf40338514ec6401def4d8bbd07777',
  raisedTokenAddress: '0x0000000000000000000000000000000000000000',
  isSell: false,
};

describe('flap mode', () => {
  it('builds init aggregate3 with getTokenV7 and optional allowance', () => {
    const plan = buildFlapInitPlan({
      chainId: 56,
      match,
      owner: '0x1111111111111111111111111111111111111111',
      inputTokenAddress: '0x2222222222222222222222222222222222222222',
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'flap.getTokenV7',
      `allowance.0x2222222222222222222222222222222222222222.${getFlapContracts(56)?.contract.toLowerCase()}`,
    ]);
  });

  it('builds amount refresh with quote and optional directional tax state', () => {
    const plan = buildFlapAmountRefreshPlan({
      chainId: 56,
      match,
      inputAmount: 100n,
      raisedTokenAddress: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
    });

    expect(plan.items.map((item) => item.id)).toEqual([
      'flap.getTokenV7',
      'flap.quoteExactInput',
      'flap.poolStateData',
    ]);
    expect(plan.items[2].allowFailure).toBe(true);
  });

  it('uses the contract-discovered raised token for a Portal quote', () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436';
    const plan = buildFlapAmountRefreshPlan({
      chainId: 56,
      match: {
        ...match,
        raisedTokenAddress,
      },
      inputAmount: 100n,
      raisedTokenAddress,
    });
    const call = decodeFunctionData({
      abi: flapQuoteAbi,
      data: plan.items[1].callData,
    });
    const params = call.args[0];

    expect(params.inputToken.toLowerCase()).toBe(raisedTokenAddress);
    expect(params.outputToken.toLowerCase()).toBe(match.mainTokenAddress);
    expect(params.inputAmount).toBe(100n);
  });

  it('includes current directional Flap taxes in the quote details', () => {
    const raisedToken: Token = {
      chainId: 56,
      address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
      symbol: 'WBNB',
      name: 'Wrapped BNB',
      decimals: 18,
    };
    const mainToken: Token = {
      chainId: 56,
      address: match.mainTokenAddress,
      symbol: 'FLAP',
      name: 'Flap Token',
      decimals: 18,
    };
    const context: QuoteRequestContext = {
      chainId: 56,
      inputToken: {
        ...raisedToken,
        address: '0x0000000000000000000000000000000000000000',
        symbol: 'BNB',
        name: 'BNB',
      },
      outputToken: mainToken,
      payAmount: '1',
      receiveAmount: '',
      quoteSide: 'exactIn',
      slippageBps: 50,
      feeMode: 'FROM_INPUT',
    };
    const tokenInfo = {
      status: 1,
      reserve: 10n,
      circulatingSupply: 100n,
      price: 1n,
      tokenVersion: 5,
      r: 0n,
      h: 0n,
      k: 0n,
      dexSupplyThresh: 1000n,
      quoteTokenAddress: raisedToken.address,
      nativeToQuoteSwapEnabled: true,
      extensionID: `0x${'0'.repeat(64)}` as `0x${string}`,
      taxRate: 500n,
      pool: '0x0000000000000000000000000000000000000000',
      progress: 1n,
      lpFeeProfile: 0,
      dexId: 0,
    };

    const quote = buildFlapQuoteResultFromAggregate({
      context,
      requestKey: 'flap-tax',
      match,
      raisedToken,
      values: {
        'flap.getTokenV7': tokenInfo,
        'flap.quoteExactInput': 10n * 10n ** 18n,
        'flap.poolStateData': [0, 300n, 500n, 0n, 0n, 0n],
      },
    });

    expect(quote.internalDetails).toMatchObject({
      taxRateText: '3',
      buyTaxBps: 300,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
  });
});
