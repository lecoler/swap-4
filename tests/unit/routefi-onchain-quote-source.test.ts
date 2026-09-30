import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { RouteFiOnchainQuoteSource } from '../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { FeeMode } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { RouteFiOnchainRawQuote } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import { clearRouteFiRouteCacheForTests } from '../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache';

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const bnb: Token = {
  chainId: 56,
  address: ZERO_ADDRESS,
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const memeToken: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'MEME',
  name: 'Meme Token',
  decimals: 18,
};

const otherMemeToken: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'OTHER',
  name: 'Other Token',
  decimals: 18,
};

const baseEth: Token = {
  chainId: 8453,
  address: ZERO_ADDRESS,
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
};

const baseUsdc: Token = {
  chainId: 8453,
  address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
};

const routeHash = `0x${'a'.repeat(64)}` as const;
const emptyReason = `0x${'0'.repeat(64)}` as const;

function context(overrides: Partial<QuoteRequestContext> = {}): QuoteRequestContext {
  return {
    chainId: 56,
    inputToken: bnb,
    outputToken: usdt,
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 75,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: '8',
    ...overrides,
  };
}

function quoteResult(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    route: {
      legs: [
        {
          protocolType: 1,
          venueKey: emptyReason,
          adapter: '0x3333333333333333333333333333333333333333',
          tokenIn: bnb.address,
          tokenOut: usdt.address,
          pool: '0x4444444444444444444444444444444444444444',
          fee: 2500,
          adapterData: '0x',
          poolHops: 1,
        },
      ],
      poolHopCount: 1,
      routeHash,
    },
    amountIn: 1000000000000000000n,
    amountOut: 300000000000000000000n,
    amountOutMin: 297000000000000000000n,
    requiredAmountIn: 1000000000000000000n,
    maxAmountIn: 0n,
    feeAmount: 0n,
    feeToken: ZERO_ADDRESS,
    candidateCount: 1n,
    failedCandidateCount: 0n,
    reason: emptyReason,
    ...overrides,
  };
}

function sourceWithQuote(result = quoteResult()) {
  const publicClient = {
    simulateContract: vi.fn().mockResolvedValue({ result }),
  };
  return { publicClient, source: new RouteFiOnchainQuoteSource({ publicClient }) };
}

describe('RouteFiOnchainQuoteSource', () => {
  afterEach(async () => {
    await clearRouteFiRouteCacheForTests();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('quotes exact input through QuoteEngine static simulation', async () => {
    const { publicClient, source } = sourceWithQuote();

    const result = await source.quote(context(), { requestKey: 'k1' });

    expect(publicClient.simulateContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
        functionName: 'quoteBestExactInput',
        args: [
          expect.objectContaining({
            tokenIn: bnb.address,
            tokenOut: usdt.address,
            amountIn: 1000000000000000000n,
            amountOut: 0n,
            feeMode: FeeMode.FROM_INPUT,
          }),
          75,
        ],
      }),
    );
    expect(result).toMatchObject({ presentation: { market: 'ordinary', executionKind: 'onchain', revision: expect.any(String) },
      sourceId: 'routefi',
      requestKey: 'k1',
      inputAmount: '1000000000000000000',
      outputAmount: '300000000000000000000',
      minReceiveAmount: '297750000000000000000',
      routeLabel: 'V3-like',
      dexType: 'V3-like',
    });
    expect(result.preview).toMatchObject({
      previewQuoteId: 'onchain-k1',
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: '300000000000000000000',
      amountOutMin: '297750000000000000000',
      routeSnapshotKey: routeHash,
      route: {
        label: 'V3-like',
        protocols: ['V3-like'],
        advancedDetails: { routeHash, poolHopCount: 1, legs: [expect.objectContaining({
          protocolLabel: 'V3-like', poolAddress: '0x4444444444444444444444444444444444444444', fee: 2500,
        })] },
      },
    });
  });

  it('uses the Base QuoteEngine and accepts its Uniswap V3 route', async () => {
    const baseQuote = quoteResult({
      route: {
        legs: [{
          protocolType: 1,
          venueKey: routeFiVenueKey('UNISWAP_V3'),
          adapter: '0x3333333333333333333333333333333333333333',
          tokenIn: baseEth.address,
          tokenOut: baseUsdc.address,
          pool: '0x4444444444444444444444444444444444444444',
          fee: 100,
          adapterData: '0x',
          poolHops: 1,
        }],
        poolHopCount: 1,
        routeHash,
      },
      amountIn: 1_000_000_000_000_000n,
      amountOut: 1_929_382n,
      amountOutMin: 1_910_088n,
      requiredAmountIn: 1_000_000_000_000_000n,
    });
    const { publicClient, source } = sourceWithQuote(baseQuote);

    const result = await source.quote(context({
      chainId: 8453,
      inputToken: baseEth,
      outputToken: baseUsdc,
      payAmount: '0.001',
      feeConfigVersion: '2',
    }), { requestKey: 'base-exact-in' });

    expect(publicClient.simulateContract).toHaveBeenCalledWith(expect.objectContaining({
      address: '0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1',
      functionName: 'quoteBestExactInput',
    }));
    expect(result).toMatchObject({
      routeLabel: 'Uniswap V3',
      dexType: 'Uniswap V3',
      outputAmount: '1929382',
      minReceiveAmount: '1914911',
      preview: {
        amountOutMin: '1914911',
      },
    });
    expect((result.raw as RouteFiOnchainRawQuote).quote.amountOutMin).toBe(1_910_088n);
  });

  it('reuses the discovered route with quoteRoute for later amount updates', async () => {
    const { publicClient, source } = sourceWithQuote();

    await source.quote(context(), { requestKey: 'route-discovery' });
    await source.quote(context({ payAmount: '2' }), { requestKey: 'route-refresh' });

    expect(publicClient.simulateContract).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        functionName: 'quoteRouteExactInput',
        args: [
          expect.objectContaining({ amountIn: 2_000_000_000_000_000_000n }),
          expect.objectContaining({ routeHash }),
          75,
        ],
      }),
    );
  });

  it('invalidates a fixed route when quoteRoute returns a different route hash', async () => {
    const replacementHash = `0x${'b'.repeat(64)}` as const;
    const publicClient = {
      simulateContract: vi.fn()
        .mockResolvedValueOnce({ result: quoteResult() })
        .mockResolvedValueOnce({
          result: quoteResult({
            route: { ...quoteResult().route, routeHash: replacementHash },
          }),
        })
        .mockResolvedValueOnce({
          result: quoteResult({
            route: { ...quoteResult().route, routeHash: replacementHash },
          }),
        }),
    };
    const source = new RouteFiOnchainQuoteSource({ publicClient });

    await source.quote(context(), { requestKey: 'route-discovery' });
    await source.quote(context({ payAmount: '2' }), { requestKey: 'route-refresh' });

    expect(publicClient.simulateContract).toHaveBeenCalledTimes(3);
    expect(publicClient.simulateContract).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ functionName: 'quoteRouteExactInput' }),
    );
    expect(publicClient.simulateContract).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ functionName: 'quoteBestExactInput' }),
    );
  });

  it('uses output fee mode when an exact-input quote requests it explicitly', async () => {
    const { publicClient, source } = sourceWithQuote();

    const result = await source.quote(context({ feeMode: 'FROM_OUTPUT' }), { requestKey: 'k-output-fee' });

    expect(publicClient.simulateContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'quoteBestExactInput',
        args: [
          expect.objectContaining({
            tokenIn: bnb.address,
            tokenOut: usdt.address,
            feeMode: FeeMode.FROM_OUTPUT,
          }),
          75,
        ],
      }),
    );
    expect(result.previewRequest?.feeMode).toBe('FROM_OUTPUT');
  });

  it('logs RouteFi quote lifecycle when quote scope is enabled', async () => {
    localStorage.setItem('w.debugScopes', 'quote');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const { source } = sourceWithQuote();

    await source.quote(context(), { requestKey: 'k-log' });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:quote]',
      'routefi:start',
      expect.objectContaining({ chainId: 56, requestKey: 'k-log' }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:quote]',
      'routefi:end',
      expect.objectContaining({ chainId: 56, requestKey: 'k-log', amountOut: '300000000000000000000' }),
    );
  });

  it('summarizes multiple RouteFi onchain protocol legs with readable DEX names', async () => {
    const { source } = sourceWithQuote(
      quoteResult({
        route: {
          legs: [
            {
              protocolType: 0,
              venueKey: emptyReason,
              adapter: '0x3333333333333333333333333333333333333333',
              tokenIn: bnb.address,
              tokenOut: usdt.address,
              pool: '0x4444444444444444444444444444444444444444',
              fee: 2500,
              adapterData: '0x',
              poolHops: 1,
            },
            {
              protocolType: 4,
              venueKey: emptyReason,
              adapter: '0x5555555555555555555555555555555555555555',
              tokenIn: usdt.address,
              tokenOut: memeToken.address,
              pool: '0x6666666666666666666666666666666666666666',
              fee: 3000,
              adapterData: '0x',
              poolHops: 1,
            },
          ],
          poolHopCount: 2,
          routeHash,
        },
      }),
    );

    const result = await source.quote(context({ outputToken: memeToken }), { requestKey: 'k_multi' });

    expect(result.dexType).toBe('V2-like -> Uniswap V4');
    expect(result.preview?.route).toMatchObject({
      label: 'V2-like -> Uniswap V4',
      protocols: ['V2-like', 'Uniswap V4'],
    });
  });

  it('keeps duplicate RouteFi onchain protocol labels aligned with each route hop', async () => {
    const { source } = sourceWithQuote(
      quoteResult({
        route: {
          legs: [
            {
              protocolType: 0,
              venueKey: emptyReason,
              adapter: '0x3333333333333333333333333333333333333333',
              tokenIn: bnb.address,
              tokenOut: usdt.address,
              pool: '0x4444444444444444444444444444444444444444',
              fee: 2500,
              adapterData: '0x',
              poolHops: 1,
            },
            {
              protocolType: 0,
              venueKey: emptyReason,
              adapter: '0x5555555555555555555555555555555555555555',
              tokenIn: usdt.address,
              tokenOut: memeToken.address,
              pool: '0x6666666666666666666666666666666666666666',
              fee: 3000,
              adapterData: '0x',
              poolHops: 1,
            },
          ],
          poolHopCount: 2,
          routeHash,
        },
      }),
    );

    const result = await source.quote(context({ outputToken: memeToken }), { requestKey: 'k_duplicate' });

    expect(result.dexType).toBe('V2-like');
    expect(result.preview?.route?.protocols).toEqual(['V2-like', 'V2-like']);
  });

  it('uses venue keys for concrete RouteFi onchain protocol labels', async () => {
    const { source } = sourceWithQuote(
      quoteResult({
        route: {
          legs: [
            {
              protocolType: 0,
              venueKey: routeFiVenueKey('FST_SWAP'),
              adapter: '0x3333333333333333333333333333333333333333',
              tokenIn: bnb.address,
              tokenOut: usdt.address,
              pool: '0x4444444444444444444444444444444444444444',
              fee: 2500,
              adapterData: '0x',
              poolHops: 1,
            },
            {
              protocolType: 2,
              venueKey: routeFiVenueKey('PANCAKE_INFINITY'),
              adapter: '0x5555555555555555555555555555555555555555',
              tokenIn: usdt.address,
              tokenOut: memeToken.address,
              pool: ZERO_ADDRESS,
              fee: 3000,
              adapterData: '0x',
              poolHops: 1,
            },
          ],
          poolHopCount: 2,
          routeHash,
        },
      }),
    );

    const result = await source.quote(context({ outputToken: memeToken }), { requestKey: 'k_venue' });

    expect(result.dexType).toBe('FSTSwap -> Pancake Infinity CL');
    expect(result.preview?.route?.protocols).toEqual(['FSTSwap', 'Pancake Infinity CL']);
    expect(result.preview?.route?.legs).toHaveLength(2);
  });

  it('quotes exact output through QuoteEngine static simulation', async () => {
    const { publicClient, source } = sourceWithQuote(
      quoteResult({
        amountIn: 1000000000000000000n,
        amountOut: 300000000000000000000n,
        amountOutMin: 0n,
        requiredAmountIn: 0n,
        maxAmountIn: 1100000000000000000n,
      }),
    );

    const result = await source.quote(
      context({
        inputToken: memeToken,
        outputToken: usdt,
        payAmount: '',
        receiveAmount: '300',
        quoteSide: 'exactOut',
      }),
      { requestKey: 'k2' },
    );

    expect(publicClient.simulateContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'quoteBestExactOutput',
        args: [
          expect.objectContaining({
            tokenIn: memeToken.address,
            tokenOut: usdt.address,
            amountIn: 0n,
            amountOut: 300000000000000000000n,
            feeMode: FeeMode.FROM_OUTPUT,
          }),
          75,
        ],
      }),
    );
    expect(result.maxPayAmount).toBe('1100000000000000000');
    expect(result.preview).toMatchObject({
      quoteSide: 'EXACT_OUTPUT',
      requestedAmountOut: '300000000000000000000',
      maxAmountIn: '1100000000000000000',
    });
  });

  it('grosses up taxed Exact Output but returns a fixed Exact Input execution snapshot', async () => {
    const requestedAmountOut = 300000000000000000000n;
    const grossAmountOut = 308641975308641975309n;
    const fixedAmountIn = 1100000000000000000n;
    const { publicClient, source } = sourceWithQuote(
      quoteResult({
        amountIn: 1000000000000000000n,
        amountOut: grossAmountOut,
        amountOutMin: 0n,
        requiredAmountIn: 1000000000000000000n,
        maxAmountIn: fixedAmountIn,
      }),
    );

    const result = await source.quote(
      context({
        inputToken: memeToken,
        outputToken: usdt,
        payAmount: '',
        receiveAmount: '300',
        quoteSide: 'exactOut',
        slippageBps: 100,
        exactOutTaxBps: 280,
      }),
      { requestKey: 'k_taxed_exact_out' },
    );

    expect(publicClient.simulateContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'quoteBestExactOutput',
        args: [expect.objectContaining({ amountIn: 0n, amountOut: grossAmountOut }), 100],
      }),
    );
    expect(result).toMatchObject({
      inputAmount: fixedAmountIn.toString(),
      outputAmount: requestedAmountOut.toString(),
      fixedPayAmount: fixedAmountIn.toString(),
      maxPayAmount: undefined,
      preview: {
        quoteSide: 'EXACT_OUTPUT',
        requestedAmountOut: requestedAmountOut.toString(),
        rawExpectedAmountOut: grossAmountOut.toString(),
        requiredAmountIn: fixedAmountIn.toString(),
        maxAmountIn: undefined,
      },
    });
    const raw = result.raw as RouteFiOnchainRawQuote;
    expect(raw.params).toMatchObject({ amountIn: fixedAmountIn, amountOut: 0n });
    expect(raw.exactOutputCompatibility).toEqual({
      mode: 'tax-compensated-exact-input',
      requestedAmountOut,
      grossAmountOut,
      taxBps: 280,
      marketSlippageBps: 100,
    });
  });

  it('supports Ethereum and X Layer while rejecting non-base token pairs', () => {
    const { source } = sourceWithQuote();

    expect(source.supports(context({ chainId: 1 }))).toBe(true);
    expect(source.supports(context({ chainId: 196 }))).toBe(true);
    expect(source.supports(context({ inputToken: memeToken, outputToken: otherMemeToken }))).toBe(false);
  });

  it('does not fabricate a quote when QuoteEngine returns ok=false', async () => {
    const { source } = sourceWithQuote(quoteResult({ ok: false, reason: emptyReason }));

    await expect(source.quote(context(), { requestKey: 'k3' })).rejects.toThrow('QUOTE_FAILED');
  });
});
