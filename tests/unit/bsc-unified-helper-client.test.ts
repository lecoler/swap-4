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
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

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

const hotIn: Token = {
  chainId: 56,
  address: '0xbe9D156892E55e7154BcD3cB0FEA677F9D3103E1',
  symbol: 'SPCXB',
  decimals: 18,
};
const hotOut: Token = {
  chainId: 56,
  address: '0x7138b48df7D98D7e3cc221BfE7192D0a178182D8',
  symbol: 'SPYB',
  decimals: 18,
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
const pairRoute: UnifiedExecutionPlan['mainRoute'] = {
  legs: [{
    protocolType: 0,
    venueKey: `0x${'66'.repeat(32)}`,
    adapter: '0x6666666666666666666666666666666666666666',
    tokenIn: hotIn.address,
    tokenOut: hotOut.address,
    pool: '0x7777777777777777777777777777777777777777',
    fee: 25,
    adapterData: '0x',
    poolHops: 1,
  }],
  poolHopCount: 1,
  routeHash: `0x${'77'.repeat(32)}`,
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

function encodedPairPrices(): `0x${string}` {
  return encodeFunctionResult({
    abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
    functionName: 'getPairTokenPrices',
    result: [[
      {
        status: 1,
        source: 2,
        priceUsdMantissa: 2n,
        priceUsdExponent10: -3,
        hasQuoteComparison: true,
        quoteSpotDeviationBps: 10n,
        routeOrigin: 2,
        hasDiscoveredPlan: false,
        priceRouteReusable: false,
        discoveredPlan: emptyPlan,
      },
      {
        status: 1,
        source: 2,
        priceUsdMantissa: 4n,
        priceUsdExponent10: -3,
        hasQuoteComparison: true,
        quoteSpotDeviationBps: 10n,
        routeOrigin: 2,
        hasDiscoveredPlan: false,
        priceRouteReusable: false,
        discoveredPlan: emptyPlan,
      },
    ], {
      applied: true,
      anchorIndex: 0,
      pairRateX18: 500_000_000_000_000_000n,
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

describe('BSC Unified pair-aware token prices', () => {
  beforeEach(() => {
    vi.resetModules();
    routeCacheMocks.get.mockReset();
    routeCacheMocks.set.mockReset();
    rpcMocks.call.mockReset();
    routeCacheMocks.get.mockResolvedValue(undefined);
  });

  it('passes the current A-to-B trade route to the pair-aware price entrypoint', async () => {
    rpcMocks.call.mockResolvedValueOnce({ data: encodedPairPrices() });
    const { getBscUnifiedTokenPrices } = await import(
      '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client',
    );

    await expect(getBscUnifiedTokenPrices({
      tokens: [hotIn, hotOut],
      pairRoute,
    })).resolves.toEqual({
      [hotIn.address.toLowerCase()]: 0.002,
      [hotOut.address.toLowerCase()]: 0.004,
    });

    const decoded = decodeFunctionData({
      abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
      data: rpcMocks.call.mock.calls[0]?.[0].data,
    });
    expect(decoded.functionName).toBe('getPairTokenPrices');
    expect(decoded.args[2]).toEqual(pairRoute);
  });

  it('keeps the independent price entrypoint when the route endpoints do not match the token pair', async () => {
    rpcMocks.call.mockResolvedValueOnce({ data: encodeFunctionResult({
      abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
      functionName: 'getTokenPrices',
      result: [
        {
          status: 1,
          source: 2,
          priceUsdMantissa: 2n,
          priceUsdExponent10: -3,
          hasQuoteComparison: false,
          quoteSpotDeviationBps: 0n,
          routeOrigin: 2,
          hasDiscoveredPlan: false,
          priceRouteReusable: false,
          discoveredPlan: emptyPlan,
        },
        {
          status: 1,
          source: 2,
          priceUsdMantissa: 4n,
          priceUsdExponent10: -3,
          hasQuoteComparison: false,
          quoteSpotDeviationBps: 0n,
          routeOrigin: 2,
          hasDiscoveredPlan: false,
          priceRouteReusable: false,
          discoveredPlan: emptyPlan,
        },
      ],
    }) });
    const { getBscUnifiedTokenPrices } = await import(
      '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-client',
    );

    await getBscUnifiedTokenPrices({
      tokens: [hotOut, hotIn],
      pairRoute,
    });

    const decoded = decodeFunctionData({
      abi: BSC_TOKEN_PRICE_LENS_V1_ABI,
      data: rpcMocks.call.mock.calls[0]?.[0].data,
    });
    expect(decoded.functionName).toBe('getTokenPrices');
  });
});
