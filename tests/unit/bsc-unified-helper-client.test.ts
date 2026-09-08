import {
  decodeFunctionData,
  encodeFunctionResult,
  zeroHash,
} from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BSC_TOKEN_PRICE_LENS_V1_ABI } from '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-abi';
import { BSC_POOL_CLASSIFIER_V1_ABI } from '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-abi';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';
import { openFourInitAbi } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-init-abi';
import type { UnifiedExecutionPlan } from '../../src/ecosystems/evm/domains/unified/core/types';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const routeCacheMocks = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
}));
const rpcMocks = vi.hoisted(() => ({ call: vi.fn() }));

vi.mock('../../src/ecosystems/evm/domains/unified/core/route-cache', () => ({
  getUnifiedRouteCache: routeCacheMocks.get,
  setUnifiedRouteCache: routeCacheMocks.set,
}));
vi.mock('../../src/ecosystems/evm/domains/unified/core/rpc-client', () => ({
  createUnifiedQuoteRpcClient: () => ({ call: rpcMocks.call }),
}));

const child: Token = {
  chainId: 56,
  address: '0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72',
  symbol: '酷马',
  name: '酷马',
  decimals: 18,
  v2Routing: {
    routerAddress: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4',
    additionalBaseAddresses: ['0x671ECbCb89EE3F85E2199294E723D309d98C4444'],
    tokenListVersion: 'test-child-price-v1',
  },
};

const migratedOpenFour = '0x186c561DB134466a444A6aA75F9Ecb0b3d93FFFf' as const;

const emptyRoute: UnifiedExecutionPlan['mainRoute'] = {
  legs: [],
  poolHopCount: 0,
  routeHash: zeroHash,
};
const priceRoute = {
  legs: [
    {
      protocolType: 1,
      venueKey: `0x${'11'.repeat(32)}` as const,
      adapter: '0x1111111111111111111111111111111111111111' as const,
      tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
      tokenOut: '0x55d398326f99059fF775485246999027B3197955' as const,
      pool: '0x172fcD41E0913e95784454622d1c3724f546f849' as const,
      fee: 100,
      adapterData: '0x' as const,
      poolHops: 1,
    },
    {
      protocolType: 0,
      venueKey: `0x${'22'.repeat(32)}` as const,
      adapter: '0x2222222222222222222222222222222222222222' as const,
      tokenIn: '0x55d398326f99059fF775485246999027B3197955' as const,
      tokenOut: '0x671ECbCb89EE3F85E2199294E723D309d98C4444' as const,
      pool: '0x16572C4561dB61083a0704ee44F695dCf568EfdD' as const,
      fee: 25,
      adapterData: '0x' as const,
      poolHops: 1,
    },
    {
      protocolType: 0,
      venueKey: `0x${'33'.repeat(32)}` as const,
      adapter: '0x3333333333333333333333333333333333333333' as const,
      tokenIn: '0x671ECbCb89EE3F85E2199294E723D309d98C4444' as const,
      tokenOut: child.address,
      pool: '0x4f9fAd62f65fC95d2E33F2a5Fd34785e21f26d35' as const,
      fee: 25,
      adapterData: '0x' as const,
      poolHops: 1,
    },
  ],
  poolHopCount: 3,
  routeHash: `0x${'44'.repeat(32)}` as const,
};
const childPlan: UnifiedExecutionPlan = {
  mainRoute: priceRoute,
  feeRoute: emptyRoute,
  feeAnchor: '0x0000000000000000000000000000000000000000',
  feeSettlement: '0x0000000000000000000000000000000000000000',
  sourceFeeAmount: 0n,
  expectedUserAmountOut: 1n,
  userAmountOutMin: 1n,
  expectedSettledFee: 0n,
  feeAmountOutMin: 0n,
  behaviorFlags: 0n,
  planHash: `0x${'55'.repeat(32)}`,
};
const emptyPlan: UnifiedExecutionPlan = {
  ...childPlan,
  mainRoute: emptyRoute,
  expectedUserAmountOut: 0n,
  userAmountOutMin: 0n,
  planHash: zeroHash,
};
function encodedChildQuote(): `0x${string}` {
  return encodeFunctionResult({
    abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
    functionName: 'quoteChildExactInputV7',
    result: [true, childPlan, zeroHash],
  });
}

function encodedChildPrice(): `0x${string}` {
  return encodeFunctionResult({
    abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
    functionName: 'getTokenPrices',
    result: [{
      status: 1,
      source: 2,
      priceUsdMantissa: 338_509_743_041_926_024n,
      priceUsdExponent10: -21,
      hasQuoteComparison: false,
      quoteSpotDeviationBps: 0n,
      routeOrigin: 1,
      hasDiscoveredPlan: false,
      priceRouteReusable: true,
      discoveredPlan: emptyPlan,
    }],
  });
}

describe('BSC Unified pool classification', () => {
  beforeEach(() => {
    vi.resetModules();
    rpcMocks.call.mockReset();
  });

  it('treats a migrated OpenFour token as a standard Unified token', async () => {
    rpcMocks.call
      .mockResolvedValueOnce({
        data: encodeFunctionResult({
          abi: BSC_POOL_CLASSIFIER_V1_ABI,
          functionName: 'classifyTokens',
          result: [{
            kind: 2,
            quoteToken: BSC_UNIFIED_V7_PROFILE.wrappedNative,
            marketState: 0,
            diagnostics: 0n,
          }],
        }),
      })
      .mockResolvedValueOnce({
        data: encodeFunctionResult({
          abi: openFourInitAbi,
          functionName: 'tokenPhase',
          result: 3,
        }),
      });
    const { classifyBscUnifiedTokens } = await import(
      '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client',
    );

    await expect(classifyBscUnifiedTokens([migratedOpenFour])).resolves.toEqual({
      [migratedOpenFour.toLowerCase()]: 'routefi',
    });
    expect(rpcMocks.call).toHaveBeenCalledTimes(2);
    const phaseCall = rpcMocks.call.mock.calls[1]?.[0];
    expect(phaseCall.to).toBe(migratedOpenFour.toLowerCase());
    expect(decodeFunctionData({ abi: openFourInitAbi, data: phaseCall.data }).functionName).toBe('tokenPhase');
  });
});

describe('BSC Unified child token price route', () => {
  beforeEach(() => {
    vi.resetModules();
    routeCacheMocks.get.mockReset();
    routeCacheMocks.set.mockReset();
    rpcMocks.call.mockReset();
    routeCacheMocks.get.mockResolvedValue(undefined);
    routeCacheMocks.set.mockResolvedValue('committed');
  });

  it('discovers a dedicated WBNB child route before calling TokenPriceLens', async () => {
    rpcMocks.call
      .mockResolvedValueOnce({ data: encodedChildQuote() })
      .mockResolvedValueOnce({ data: encodedChildPrice() });
    const { getBscUnifiedTokenPrices } = await import(
      '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client',
    );

    await expect(getBscUnifiedTokenPrices({
      tokens: [child],
      poolKinds: { [child.address.toLowerCase()]: 'routefi' },
    })).resolves.toEqual({ [child.address.toLowerCase()]: 0.000338509743041926 });

    const childCall = rpcMocks.call.mock.calls[0]?.[0];
    const decodedChildCall = decodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      data: childCall.data,
    });
    expect(decodedChildCall.functionName).toBe('quoteChildExactInputV7');
    expect(decodedChildCall.args).toEqual([{
      tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
      tokenOut: child.address,
      amountIn: 1_000_000_000_000_000n,
      slippageBps: 100,
    }, [{
      childToken: child.address,
      router: child.v2Routing!.routerAddress,
      baseTokens: child.v2Routing!.additionalBaseAddresses,
    }]]);

    const lensCall = rpcMocks.call.mock.calls[1]?.[0];
    const decodedLensCall = decodeFunctionData({
      abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
      data: lensCall.data,
    });
    expect(decodedLensCall.functionName).toBe('getTokenPrices');
    expect(decodedLensCall.args[1][0]?.cachedRoute).toEqual(priceRoute);
    expect(routeCacheMocks.set).toHaveBeenCalledWith(expect.objectContaining({
      identity: expect.objectContaining({
        tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        tokenOut: child.address.toLowerCase(),
        mode: 'parent-child',
        quoteSide: 'exactIn',
      }),
      plan: childPlan,
      routeHash: priceRoute.routeHash,
      origin: 'price-lens',
    }));
  });

  it('reuses the independent child price route without repeating full child discovery', async () => {
    routeCacheMocks.get.mockResolvedValue({
      identity: {},
      plan: childPlan,
      routeHash: priceRoute.routeHash,
      origin: 'price-lens',
      lastUsedAt: Date.now(),
      lastPriceBestDiscoveredAt: Date.now(),
    });
    rpcMocks.call.mockResolvedValueOnce({ data: encodedChildPrice() });
    const { getBscUnifiedTokenPrices } = await import(
      '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client',
    );

    await getBscUnifiedTokenPrices({
      tokens: [child],
      poolKinds: { [child.address.toLowerCase()]: 'routefi' },
    });

    expect(rpcMocks.call).toHaveBeenCalledOnce();
    const decoded = decodeFunctionData({
      abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
      data: rpcMocks.call.mock.calls[0]?.[0].data,
    });
    expect(decoded.functionName).toBe('getTokenPrices');
    expect(routeCacheMocks.set).not.toHaveBeenCalled();
  });
});

describe('BSC Unified independent market price routes', () => {
  beforeEach(() => {
    vi.resetModules();
    routeCacheMocks.get.mockReset();
    routeCacheMocks.set.mockReset();
    rpcMocks.call.mockReset();
    routeCacheMocks.get.mockResolvedValue(undefined);
  });

  const token: Token = {
    chainId: 56,
    address: '0x6Fea00cABafcc53Cf213241653539Fb592e58888',
    symbol: '王者归来',
    decimals: 18,
  };
  const marketPlan: UnifiedExecutionPlan = {
    ...childPlan,
    mainRoute: { ...priceRoute, legs: [{ ...priceRoute.legs[0]!, tokenOut: token.address }] },
  };
  const encodeMarketPrice = (discovered: boolean) => encodeFunctionResult({
    abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
    functionName: 'getTokenPrices',
    result: [{
      status: 1, source: 2, priceUsdMantissa: 545462632602658100n,
      priceUsdExponent10: -18, hasQuoteComparison: false,
      quoteSpotDeviationBps: 0n, routeOrigin: discovered ? 2 : 1,
      hasDiscoveredPlan: discovered, priceRouteReusable: true,
      discoveredPlan: discovered ? marketPlan : emptyPlan,
    }],
  });

  it('uses an independent price namespace even when a small trade has a different route', async () => {
    routeCacheMocks.get.mockImplementation(async (identity) => identity.purpose === 'market-price'
      ? undefined : { plan: marketPlan, origin: 'trade' });
    rpcMocks.call.mockResolvedValue({ data: encodeMarketPrice(true) });
    const { getBscUnifiedTokenPrices } = await import(
      '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client',
    );
    await expect(getBscUnifiedTokenPrices({ tokens: [token] })).resolves.toEqual({
      [token.address.toLowerCase()]: 0.5454626326026581,
    });
    expect(routeCacheMocks.get).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'market-price' }));
    const decoded = decodeFunctionData({ abi: BSC_TOKEN_PRICE_LENS_V1_ABI, data: rpcMocks.call.mock.calls[0]![0].data });
    expect(decoded.functionName).toBe('getTokenPrices');
    expect(decoded.args[1][0]!.cachedRoute).toEqual(emptyRoute);
    expect(routeCacheMocks.set).toHaveBeenCalledWith(expect.objectContaining({
      identity: expect.objectContaining({ purpose: 'market-price' }), plan: marketPlan,
    }));
    expect(routeCacheMocks.set).toHaveBeenCalledWith(expect.objectContaining({
      identity: expect.not.objectContaining({ purpose: 'market-price' }), origin: 'price-lens',
    }));
  });

  it.each([
    ['fresh', 1000, 'price-lens', true],
    ['expired', 31000, 'price-lens', false],
    ['future timestamp', -1000, 'price-lens', false],
    ['trade-owned', 1000, 'trade', false],
  ] as const)('only reuses a fresh independently discovered route: %s', async (_, age, origin, reusable) => {
    routeCacheMocks.get.mockResolvedValue({
      plan: marketPlan, origin, lastPriceBestDiscoveredAt: Date.now() - age,
    });
    rpcMocks.call.mockResolvedValue({ data: encodeMarketPrice(!reusable) });
    const { getBscUnifiedTokenPrices } = await import(
      '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client',
    );
    await getBscUnifiedTokenPrices({ tokens: [token] });
    const decoded = decodeFunctionData({ abi: BSC_TOKEN_PRICE_LENS_V1_ABI, data: rpcMocks.call.mock.calls[0]![0].data });
    expect(decoded.args[1][0]!.cachedRoute).toEqual(reusable ? marketPlan.mainRoute : emptyRoute);
    if (reusable) expect(routeCacheMocks.set).not.toHaveBeenCalled();
  });
});
