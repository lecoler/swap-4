import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeErrorResult,
  encodeFunctionResult,
  parseAbiParameters,
} from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { handlerTaxAbi } from '../../src/ecosystems/evm/domains/handler/handler-tax-abi';
import {
  buildHandlerTaxSimulationRequest,
  clearHandlerTaxState,
  combinePairTax,
  commonTokenTaxResult,
  decodeTaxSimulationError,
  resolveHandlerTaxTargetToken,
  simulateHandlerTokenTax,
  simulateHandlerTokenTaxes,
} from '../../src/ecosystems/evm/domains/handler/handler-tax';
import {
  getHandlerTaxSampleWei,
  HANDLER_TAX_MIN_OUT,
  HANDLER_TAX_TRANSFER_PROBE_ADDRESS,
} from '../../src/ecosystems/evm/domains/handler/handler-config';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import type { HandlerPreparedTaxRoutes } from '../../src/ecosystems/evm/domains/handler/handler-types';

const bnb: Token = {
  chainId: 56,
  address: ZERO_ADDRESS,
  symbol: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

const taxedToken: Token = {
  chainId: 56,
  address: '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d',
  symbol: 'TAX',
  decimals: 18,
};

const secondTaxedToken: Token = {
  chainId: 56,
  address: '0x3333333333333333333333333333333333333333',
  symbol: 'TAX2',
  decimals: 18,
};
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c' as const;
const WETH = '0x4200000000000000000000000000000000000006' as const;
const ROBINHOOD_WETH = '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73' as const;
const baseToken: Token = {
  chainId: 8453,
  address: '0x2Ce1340F1d402aE75aFEb55003d7491645dB1857',
  symbol: 'WAGMI',
  decimals: 18,
};
const robinhoodTaxedToken: Token = {
  chainId: 4663,
  address: '0x947d3fac9657f039fd230fd19b7f553c6a54e4fc',
  symbol: 'RV4',
  decimals: 18,
};
const V2_PATH = parseAbiParameters('address[] path');
const HANDLER_TAX_SAMPLE_WEI = getHandlerTaxSampleWei(56)!;
const BASE_HANDLER_TAX_SAMPLE_WEI = getHandlerTaxSampleWei(8453)!;

function preparedTaxRoutes(
  amountOut = 1000n,
  targetToken = taxedToken,
  wrappedNative: `0x${string}` = WBNB,
  sampleAmount = HANDLER_TAX_SAMPLE_WEI,
): HandlerPreparedTaxRoutes {
  const route = (tokenIn: `0x${string}`, tokenOut: `0x${string}`) => ({
    legs: [{
      protocolType: 0,
      venueKey: `0x${'1'.repeat(64)}` as `0x${string}`,
      adapter: '0x1111111111111111111111111111111111111111' as const,
      tokenIn,
      tokenOut,
      pool: '0x2222222222222222222222222222222222222222' as const,
      fee: 0,
      adapterData: encodeAbiParameters(V2_PATH, [[tokenIn, tokenOut]]),
      poolHops: 1,
    }],
    poolHopCount: 1,
    routeHash: `0x${'2'.repeat(64)}` as `0x${string}`,
  });
  return {
    buyQuote: {
      ok: true,
      route: route(wrappedNative, targetToken.address as `0x${string}`),
      amountIn: sampleAmount,
      amountOut,
      amountOutMin: amountOut,
      requiredAmountIn: sampleAmount,
      maxAmountIn: sampleAmount,
      feeAmount: 0n,
      feeToken: ZERO_ADDRESS,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: '0x',
    },
    sellQuote: {
      ok: true,
      route: route(targetToken.address as `0x${string}`, wrappedNative),
      amountIn: amountOut,
      amountOut: sampleAmount,
      amountOutMin: sampleAmount,
      requiredAmountIn: amountOut,
      maxAmountIn: amountOut,
      feeAmount: 0n,
      feeToken: ZERO_ADDRESS,
      candidateCount: 1n,
      failedCandidateCount: 0n,
      reason: '0x',
    },
  };
}

function taxError(args: readonly [number, number, bigint, bigint, bigint, bigint, bigint, bigint]) {
  return {
    data: encodeErrorResult({
      abi: handlerTaxAbi,
      errorName: 'TaxSimulationResult',
      args,
    }),
  };
}

const aggregate3ValueAbi = [
  {
    type: 'function',
    name: 'aggregate3Value',
    stateMutability: 'payable',
    inputs: [
      {
        name: 'calls',
        type: 'tuple[]',
        components: [
          { name: 'target', type: 'address' },
          { name: 'allowFailure', type: 'bool' },
          { name: 'value', type: 'uint256' },
          { name: 'callData', type: 'bytes' },
        ],
      },
    ],
    outputs: [
      {
        name: 'returnData',
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
  },
] as const;

function handlerCallsFromClient(call: ReturnType<typeof vi.fn>) {
  const data = call.mock.calls[0]?.[0]?.data as `0x${string}`;
  const decoded = decodeFunctionData({ abi: aggregate3ValueAbi, data });
  return decoded.args[0] as readonly {
    target: `0x${string}`;
    allowFailure: boolean;
    value: bigint;
    callData: `0x${string}`;
  }[];
}

describe('handler tax simulation', () => {
  beforeEach(() => {
    clearHandlerTaxState();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('selects the non-base token as the tax target', () => {
    expect(resolveHandlerTaxTargetToken({ chainId: 56, tokenIn: bnb, tokenOut: taxedToken })).toBe(taxedToken);
    expect(resolveHandlerTaxTargetToken({ chainId: 56, tokenIn: taxedToken, tokenOut: usdt })).toBe(taxedToken);
    expect(resolveHandlerTaxTargetToken({ chainId: 56, tokenIn: bnb, tokenOut: usdt })).toBeUndefined();
  });

  it('builds the prefunded tax simulation request with loose minOut values', () => {
    const request = buildHandlerTaxSimulationRequest({
      chainId: 56,
      targetToken: taxedToken,
      deadline: 123n,
    });

    expect(request.buyParams).toMatchObject({
      tokenIn: ZERO_ADDRESS,
      tokenOut: taxedToken.address,
      amountIn: HANDLER_TAX_SAMPLE_WEI,
      amountOut: 0n,
      feeMode: 0,
    });
    expect(request.sellParams).toMatchObject({
      tokenIn: taxedToken.address,
      tokenOut: ZERO_ADDRESS,
      amountIn: 0n,
      amountOut: 0n,
      feeMode: 1,
    });
    expect(request.buyMinOut).toBe(HANDLER_TAX_MIN_OUT);
    expect(request.sellMinOut).toBe(HANDLER_TAX_MIN_OUT);
    expect(request.transferProbe).toBe(HANDLER_TAX_TRANSFER_PROBE_ADDRESS);
    expect(request.transferProbe).not.toBe(ZERO_ADDRESS);
    expect(request.transferProbe.toLowerCase()).not.toBe('0x000000000000000000000000000000000000dead');
    expect(request.flags).toBe(7);
    expect(request.deadline).toBe(123n);
  });

  it('uses the 0.0001 ETH prefunded sample for Base', () => {
    const request = buildHandlerTaxSimulationRequest({
      chainId: 8453,
      targetToken: baseToken,
      deadline: 123n,
    });

    expect(request.buyParams.amountIn).toBe(BASE_HANDLER_TAX_SAMPLE_WEI);
    expect(request.buyParams.tokenOut).toBe(baseToken.address.toLowerCase());
    expect(request.sellParams.tokenIn).toBe(baseToken.address.toLowerCase());
  });

  it('does not use the independent-route entry on Base', async () => {
    const call = vi.fn();

    await expect(simulateHandlerTokenTax({
      chainId: 8453,
      targetToken: baseToken,
      client: { call },
    })).resolves.toMatchObject({ status: 'unavailable' });
    expect(call).not.toHaveBeenCalled();
  });

  it('uses only the routed tax entry for a complete Base V2/V3 route pair', async () => {
    const returnData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData }],
      }),
    });

    const result = await simulateHandlerTokenTaxes({
      chainId: 8453,
      targetTokens: [baseToken],
      client: { call },
      preparedRoutesByToken: {
        [baseToken.address.toLowerCase()]: preparedTaxRoutes(
          1000n,
          baseToken,
          WETH,
          BASE_HANDLER_TAX_SAMPLE_WEI,
        ),
      },
    });

    const [handlerCall] = handlerCallsFromClient(call);
    expect(handlerCall?.target).toBe('0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042');
    expect(decodeFunctionData({ abi: handlerTaxAbi, data: handlerCall!.callData }).functionName)
      .toBe('simulateTokenTaxesWithRoutes');
    expect(result[baseToken.address.toLowerCase()]).toMatchObject({
      status: 'success',
      simulationMode: 'paired-route',
    });
  });

  it('returns unavailable on Base when prepared routes are missing', async () => {
    const call = vi.fn();

    const result = await simulateHandlerTokenTaxes({
      chainId: 8453,
      targetTokens: [baseToken],
      client: { call },
    });

    expect(result[baseToken.address.toLowerCase()]).toMatchObject({ status: 'unavailable' });
    expect(call).not.toHaveBeenCalled();
  });

  it('uses the Handler prefunded balance path and decodes TaxSimulationResult custom errors into tax bps', async () => {
    const call = vi.fn().mockRejectedValue(taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 95n]));

    const result = await simulateHandlerTokenTax({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      client: { call },
    });

    expect(call).toHaveBeenCalledOnce();
    expect(call.mock.calls[0][0]).toMatchObject({
      to: '0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309',
      value: 0n,
    });
    const decoded = decodeFunctionData({ abi: handlerTaxAbi, data: call.mock.calls[0][0].data });
    expect(decoded.args[0]).toEqual({
      quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
      swapExecutor: '0x5676367988904FDc749ADC994686Bbb1DB2e2184',
    });
    expect(result).toMatchObject({
      status: 'success',
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 500,
      failedStage: 0,
      statusBits: 7,
    });
  });

  it('rounds protective tax bps up and retains a completed buy stage after sell failure', async () => {
    const expectedBuyOut = 6_463_888_499_598_102_269_795n;
    const actualBuyOut = 6_399_249_614_602_121_247_098n;
    const transferAmount = 639_924_961_460_212_124_709n;
    const call = vi.fn().mockRejectedValue(taxError([
      5,
      2,
      expectedBuyOut,
      actualBuyOut,
      87_154_993_388_223n,
      0n,
      transferAmount,
      transferAmount,
    ]));

    const result = await simulateHandlerTokenTax({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      client: { call },
    });

    expect(result).toMatchObject({
      status: 'failed',
      buyTaxBps: 100,
      sellTaxBps: null,
      transferTaxBps: 0,
      failedStage: 2,
      statusBits: 5,
      freshness: 'fresh',
      readiness: 'trusted-exact',
    });
  });

  it('reuses a completed independent-route result within its fresh TTL', async () => {
    const call = vi.fn().mockRejectedValue(taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 95n]));

    await simulateHandlerTokenTax({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      client: { call },
    });
    await simulateHandlerTokenTax({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      client: { call },
    });

    expect(call).toHaveBeenCalledOnce();
  });

  it('batches Handler tax simulations through aggregate3Value', async () => {
    const returnData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData }],
      }),
    });

    const result = await simulateHandlerTokenTaxes({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      account: '0xad9ed10fac1926001fec9f84bf39625f671bd4d1',
      targetTokens: [taxedToken],
      client: { call },
    });

    expect(call).toHaveBeenCalledWith(expect.objectContaining({
      to: '0xcA11bde05977b3631167028862bE2a173976CA11',
      value: 0n,
      account: '0xad9ed10fac1926001fec9f84bf39625f671bd4d1',
    }));
    expect(result[taxedToken.address.toLowerCase()]).toMatchObject({
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
  });

  it('logs batch Handler tax simulation events when handler-tax scope is enabled', async () => {
    localStorage.setItem('w.debugScopes', 'handler-tax');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const returnData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData }],
      }),
    });

    await simulateHandlerTokenTaxes({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      targetTokens: [taxedToken],
      client: { call },
      preparedRoutesByToken: {
        [taxedToken.address.toLowerCase()]: preparedTaxRoutes(),
      },
    });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:handler-tax]',
      'simulate:start',
      expect.objectContaining({
        chainId: 56,
        sampleValueWei: HANDLER_TAX_SAMPLE_WEI.toString(),
        routedCount: 1,
        internalCount: 0,
        fallbackReasonCounts: {},
      }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:handler-tax]',
      'simulate:end',
      expect.objectContaining({ chainId: 56, successCount: 1 }),
    );
  });

  it('logs aggregate3Value details when value-multicall scope is enabled', async () => {
    localStorage.setItem('w.debugScopes', 'value-multicall');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const returnData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData }],
      }),
    });

    await simulateHandlerTokenTaxes({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      targetTokens: [taxedToken],
      client: { call },
      preparedRoutesByToken: {
        [taxedToken.address.toLowerCase()]: preparedTaxRoutes(),
      },
    });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:value-multicall]',
      'aggregate3Value:start',
      expect.objectContaining({
        chainId: 56,
        itemCount: 1,
        totalValueWei: '0',
        items: expect.arrayContaining([
          expect.objectContaining({
            target: expect.any(String),
            valueWei: '0',
          }),
        ]),
      }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:value-multicall]',
      'aggregate3Value:end',
      expect.objectContaining({ chainId: 56, itemCount: 1, failureCount: 1 }),
    );
    debug.mockRestore();
  });

  it('uses the routed Handler entry when both prewarmed routes are valid', async () => {
    const returnData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData }],
      }),
    });

    const result = await simulateHandlerTokenTaxes({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      targetTokens: [taxedToken],
      client: { call },
      preparedRoutesByToken: {
        [taxedToken.address.toLowerCase()]: preparedTaxRoutes(),
      },
    });

    expect(call).toHaveBeenCalledOnce();
    const [handlerCall] = handlerCallsFromClient(call);
    const decoded = decodeFunctionData({ abi: handlerTaxAbi, data: handlerCall.callData });
    expect(decoded.functionName).toBe('simulateTokenTaxesWithRoutes');
    expect(decoded.args[0]).toEqual({
      quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
      swapExecutor: '0x5676367988904FDc749ADC994686Bbb1DB2e2184',
    });
    const request = decoded.args[1] as { buyExpectedOut: bigint; base: { buyParams: { feeMode: number }; sellParams: { feeMode: number } } };
    expect(request.buyExpectedOut).toBe(1000n);
    expect(request.base.buyParams.feeMode).toBe(0);
    expect(request.base.sellParams.feeMode).toBe(1);
    expect(result[taxedToken.address.toLowerCase()]).toMatchObject({
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
  });

  it.each([2, 4])('uses the original Handler entry for V4-family protocol %s without reversing it', async (protocolType) => {
    const returnData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData }],
      }),
    });
    const prepared = preparedTaxRoutes();
    prepared.buyQuote = {
      ...prepared.buyQuote,
      route: {
        ...prepared.buyQuote.route,
        legs: prepared.buyQuote.route.legs.map((leg) => ({ ...leg, protocolType, adapterData: '0x' })),
      },
    };
    delete prepared.sellQuote;

    const result = await simulateHandlerTokenTaxes({
      chainId: 56,
      targetTokens: [taxedToken],
      client: { call },
      preparedRoutesByToken: { [taxedToken.address.toLowerCase()]: prepared },
    });

    const [handlerCall] = handlerCallsFromClient(call);
    expect(decodeFunctionData({ abi: handlerTaxAbi, data: handlerCall.callData }).functionName).toBe('simulateTokenTaxes');
    expect(result[taxedToken.address.toLowerCase()]).toMatchObject({
      status: 'success',
      simulationMode: 'independent-route',
      freshness: 'fresh',
    });
  });

  it('uses Robinhood independent tax only for a prepared protocolType=4 route', async () => {
    const returnData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData }],
      }),
    });
    const prepared = preparedTaxRoutes(
      1000n,
      robinhoodTaxedToken,
      ROBINHOOD_WETH,
      getHandlerTaxSampleWei(4663)!,
    );
    prepared.buyQuote = {
      ...prepared.buyQuote,
      route: {
        ...prepared.buyQuote.route,
        legs: prepared.buyQuote.route.legs.map((leg) => ({
          ...leg,
          protocolType: 4,
          adapterData: '0x',
        })),
      },
    };
    delete prepared.sellQuote;

    const result = await simulateHandlerTokenTaxes({
      chainId: 4663,
      targetTokens: [robinhoodTaxedToken],
      client: { call },
      preparedRoutesByToken: {
        [robinhoodTaxedToken.address.toLowerCase()]: prepared,
      },
    });

    const [handlerCall] = handlerCallsFromClient(call);
    const decoded = decodeFunctionData({ abi: handlerTaxAbi, data: handlerCall.callData });
    expect(handlerCall.target).toBe('0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1');
    expect(decoded.functionName).toBe('simulateTokenTaxes');
    expect(decoded.args[0]).toEqual({
      quoteEngine: '0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433',
      swapExecutor: '0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f',
    });
    expect(result[robinhoodTaxedToken.address.toLowerCase()]).toMatchObject({
      status: 'success',
      simulationMode: 'independent-route',
    });
  });

  it('does not let Robinhood use Infinity or an unscoped independent tax call', async () => {
    const call = vi.fn();
    const prepared = preparedTaxRoutes(
      1000n,
      robinhoodTaxedToken,
      ROBINHOOD_WETH,
      getHandlerTaxSampleWei(4663)!,
    );
    prepared.buyQuote = {
      ...prepared.buyQuote,
      route: {
        ...prepared.buyQuote.route,
        legs: prepared.buyQuote.route.legs.map((leg) => ({
          ...leg,
          protocolType: 2,
          adapterData: '0x',
        })),
      },
    };
    delete prepared.sellQuote;

    const scoped = await simulateHandlerTokenTaxes({
      chainId: 4663,
      targetTokens: [robinhoodTaxedToken],
      client: { call },
      preparedRoutesByToken: {
        [robinhoodTaxedToken.address.toLowerCase()]: prepared,
      },
    });
    const unscoped = await simulateHandlerTokenTax({
      chainId: 4663,
      targetToken: robinhoodTaxedToken,
      client: { call },
    });

    expect(scoped[robinhoodTaxedToken.address.toLowerCase()]).toMatchObject({
      status: 'unavailable',
    });
    expect(unscoped).toMatchObject({ status: 'unavailable' });
    expect(call).not.toHaveBeenCalled();
  });

  it('falls back to the internal Handler entry when prepared routes are unavailable', async () => {
    const returnData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData }],
      }),
    });

    const result = await simulateHandlerTokenTaxes({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      targetTokens: [taxedToken],
      client: { call },
    });

    const [handlerCall] = handlerCallsFromClient(call);
    const decoded = decodeFunctionData({ abi: handlerTaxAbi, data: handlerCall.callData });
    expect(decoded.functionName).toBe('simulateTokenTaxes');
    expect(result[taxedToken.address.toLowerCase()]?.status).toBe('success');
  });

  it.each([
    ['zero buy output', preparedTaxRoutes(0n)],
    ['missing sell route', { buyQuote: preparedTaxRoutes().buyQuote }],
    ['invalid sell route', {
      ...preparedTaxRoutes(),
      sellQuote: {
        ...preparedTaxRoutes().sellQuote!,
        route: { ...preparedTaxRoutes().sellQuote!.route, routeHash: `0x${'0'.repeat(64)}` as `0x${string}` },
      },
    }],
  ])('marks %s unavailable without internal fallback', async (_label, prepared) => {
    const call = vi.fn();

    const result = await simulateHandlerTokenTaxes({
      chainId: 56,
      targetTokens: [taxedToken],
      client: { call },
      preparedRoutesByToken: { [taxedToken.address.toLowerCase()]: prepared },
    });

    expect(call).not.toHaveBeenCalled();
    expect(result[taxedToken.address.toLowerCase()]).toMatchObject({ status: 'unavailable' });
  });

  it('batches valid routed simulations while leaving missing prepared routes unavailable', async () => {
    const resultData = taxError([7, 0, 1000n, 950n, 2000n, 1900n, 100n, 100n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData: resultData }],
      }),
    });

    const result = await simulateHandlerTokenTaxes({
      chainId: 56,
      targetTokens: [taxedToken, secondTaxedToken],
      client: { call },
      preparedRoutesByToken: {
        [taxedToken.address.toLowerCase()]: preparedTaxRoutes(),
      },
    });

    const functionNames = handlerCallsFromClient(call).map((item) =>
      decodeFunctionData({ abi: handlerTaxAbi, data: item.callData }).functionName,
    );
    expect(functionNames).toEqual(['simulateTokenTaxesWithRoutes']);
    expect(result[secondTaxedToken.address.toLowerCase()]).toMatchObject({ status: 'unavailable' });
  });

  it('does not retry a routed stage failure through the internal entry', async () => {
    const failedData = taxError([1, 2, 1000n, 950n, 0n, 0n, 100n, 95n]).data;
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3ValueAbi,
        functionName: 'aggregate3Value',
        result: [{ success: false, returnData: failedData }],
      }),
    });

    const result = await simulateHandlerTokenTaxes({
      chainId: 56,
      targetTokens: [taxedToken],
      client: { call },
      preparedRoutesByToken: { [taxedToken.address.toLowerCase()]: preparedTaxRoutes() },
    });

    expect(call).toHaveBeenCalledOnce();
    const handlerCalls = handlerCallsFromClient(call);
    expect(handlerCalls).toHaveLength(1);
    expect(decodeFunctionData({ abi: handlerTaxAbi, data: handlerCalls[0].callData }).functionName)
      .toBe('simulateTokenTaxesWithRoutes');
    expect(result[taxedToken.address.toLowerCase()]).toMatchObject({ status: 'failed', failedStage: 2 });
  });

  it('keeps buy tax unavailable when the expected buy quote is unavailable', async () => {
    const call = vi.fn().mockRejectedValue(taxError([7, 0, 0n, 950n, 2000n, 1900n, 100n, 100n]));

    const result = await simulateHandlerTokenTax({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      client: { call },
    });

    expect(result.buyTaxBps).toBeNull();
    expect(result.sellTaxBps).toBe(500);
    expect(result.transferTaxBps).toBe(0);
  });

  it('does not report a failed Handler buy simulation as 100 percent tax', async () => {
    const call = vi.fn().mockRejectedValue(taxError([0, 1, 1000n, 0n, 0n, 0n, 0n, 0n]));

    const result = await simulateHandlerTokenTax({
      chainId: 56,
      tokenIn: bnb,
      tokenOut: taxedToken,
      client: { call },
    });

    expect(result).toMatchObject({
      status: 'failed',
      buyTaxBps: null,
      sellTaxBps: null,
      transferTaxBps: null,
      failedStage: 1,
      statusBits: 0,
    });
  });

  it('returns unavailable for unsupported or excluded tokens without calling Handler', async () => {
    const call = vi.fn();

    await expect(simulateHandlerTokenTax({ chainId: 56, tokenIn: bnb, tokenOut: usdt, client: { call } })).resolves.toMatchObject({
      status: 'unavailable',
    });
    await expect(simulateHandlerTokenTax({ chainId: 1, tokenIn: bnb, tokenOut: taxedToken, client: { call } })).resolves.toMatchObject({
      status: 'unavailable',
    });
    expect(call).not.toHaveBeenCalled();
  });

  it('treats non Handler reverts as failed instead of zero tax', () => {
    expect(decodeTaxSimulationError({ data: '0x1234' })).toBeUndefined();
  });

  it('combines input and output token taxes for the swap detail display', () => {
    const combined = combinePairTax({
      tokenInTax: commonTokenTaxResult(),
      tokenOutTax: {
        status: 'success',
        buyTaxBps: 500,
        sellTaxBps: 300,
        transferTaxBps: 200,
        failedStage: 0,
        statusBits: 7,
      },
    });

    expect(commonTokenTaxResult()).toMatchObject({ buyTaxBps: 0, sellTaxBps: 0, transferTaxBps: 0 });
    expect(combined.buyTaxBps).toBe(500);
    expect(combined.sellTaxBps).toBe(300);
    expect(combined.transferTaxBps).toBe(200);
    expect(combined.status).toBe('success');
  });
});
