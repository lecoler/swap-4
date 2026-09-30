import { describeRouteFiTrade } from '../routefi/onchain/trade-presentation';
import { QUOTE_ENGINE_ABI } from '../routefi/onchain/abi';
import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import { decodeQuoteFailureReason } from '../routefi/onchain/quote-failure-reason';
import { inferOnchainFeeMode, FeeMode } from '../routefi/onchain/fee-mode';
import { createRouteFiQuoteRpcClient } from '../routefi/onchain/quote-rpc-client';
import { buildRouteFiProtocolLabels, buildRouteFiRouteLabel } from '../routefi/onchain/protocol-label';
import { buildRouteFiAdvancedRouteDetails } from '../routefi/onchain/route-details';
import type {
  QuoteParams,
  RouteFiExactOutputCompatibility,
  RouteFiOnchainQuoteResult,
  RouteFiOnchainRawQuote,
  RouteFiOnchainRoute,
} from '../routefi/onchain/types';
import {
  grossUpRouteFiExactOutput,
  isRouteFiTaxCompensatedExactOutput,
} from '../routefi/onchain/exact-output-compat';
import type { Address, FeeMode as PreviewFeeMode, PreviewQuote, PreviewRequest, RouteInfo } from '../trading/types';
import { decimalToUnits } from '../../../../shared/amount';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from './quote-source';
import { QuoteUnsupportedError, toPreviewQuoteSide } from './quote-source';
import { computeExactInputAmountOutMin } from './exact-input-min-receive';
import {
  buildRouteFiBestRefreshAmountKey,
  buildRouteFiRouteCacheContext,
  deleteRouteFiRouteCacheEntry,
  getRouteFiRouteCacheEntry,
  noteRouteFiBestRefreshFailure,
  requestRouteFiBestRefresh,
  requestRouteFiBestRefreshBand,
  runRouteFiQuoteSingleFlight,
} from './cache/routefi-route-cache';

export type QuoteFunctionName = 'quoteBestExactInput' | 'quoteBestExactOutput';
export type RouteQuoteFunctionName = 'quoteRouteExactInput' | 'quoteRouteExactOutput';

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

export interface RouteFiOnchainPublicClient {
  simulateContract(request: {
    address: Address;
    abi: typeof QUOTE_ENGINE_ABI;
    functionName: QuoteFunctionName | RouteQuoteFunctionName;
    args: readonly [QuoteParams, number] | readonly [QuoteParams, RouteFiOnchainRoute, number];
  }): Promise<{ result: RouteFiOnchainQuoteResult }>;
}

interface RouteFiOnchainQuoteSourceOptions {
  publicClient?: RouteFiOnchainPublicClient;
}

export class RouteFiOnchainQuoteSource implements QuoteSource {
  readonly id = 'routefi' as const;
  readonly name = 'RouteFi Onchain';
  readonly priority = 10;

  constructor(private readonly options: RouteFiOnchainQuoteSourceOptions = {}) {}

  supports(context: QuoteRequestContext): boolean {
    const config = getRouteFiOnchainConfig(context.chainId);
    if (!config.enabled) return false;
    try {
      inferOnchainFeeMode(context.chainId, context.inputToken.address, context.outputToken.address);
      return true;
    } catch {
      return false;
    }
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const config = getRouteFiOnchainConfig(context.chainId);
    if (!config.enabled) throw new QuoteUnsupportedError(config.reason);

    const params = buildQuoteParams(context);
    const bestFunctionName: QuoteFunctionName = context.quoteSide === 'exactIn' ? 'quoteBestExactInput' : 'quoteBestExactOutput';
    const routeFunctionName: RouteQuoteFunctionName = context.quoteSide === 'exactIn' ? 'quoteRouteExactInput' : 'quoteRouteExactOutput';
    const cacheContext = buildRouteFiRouteCacheContext(context);
    let cachedRoute = await getRouteFiRouteCacheEntry(cacheContext);
    const startedAt = now();
    if (__DEV_EVENT_LOG__) {
      logDevEvent('quote', 'routefi:start', () => ({
        chainId: context.chainId,
        quoteSide: context.quoteSide,
        tokenIn: context.inputToken.address,
        tokenOut: context.outputToken.address,
        requestKey: options.requestKey,
      }));
    }
    let quote: RouteFiOnchainQuoteResult;
    try {
      const read = async (route?: RouteFiOnchainRoute) => runRouteFiQuoteSingleFlight({
        context: cacheContext,
        requestKey: options.requestKey,
        routeHash: route?.routeHash,
      }, async () => this.options.publicClient
        ? (await this.options.publicClient.simulateContract({
            address: config.contracts.quoteEngine,
            abi: QUOTE_ENGINE_ABI,
            functionName: route ? routeFunctionName : bestFunctionName,
            args: route ? [params, route, context.slippageBps] : [params, context.slippageBps],
          })).result
        : await quoteViaDirectRpc(
            context.chainId,
            config.contracts.quoteEngine,
            route ? routeFunctionName : bestFunctionName,
            params,
            context.slippageBps,
            route,
          ));
      const discoverBest = () => requestRouteFiBestRefresh({
        context: cacheContext,
        amountKey: buildRouteFiBestRefreshAmountKey(context),
        priority: 'user',
        task: () => read(),
      });
      if (cachedRoute) quote = await read(cachedRoute.route);
      else {
        const discovery = await discoverBest();
        if (discovery.status === 'superseded' || !discovery.quote) throw new Error('ROUTEFI_BEST_REFRESH_SUPERSEDED');
        quote = discovery.quote;
      }
      if (cachedRoute && !isUsableFixedRouteQuote(quote, cachedRoute.route)) {
        await deleteRouteFiRouteCacheEntry(cacheContext);
        cachedRoute = undefined;
        const discovery = await discoverBest();
        if (discovery.status === 'superseded' || !discovery.quote) throw new Error('ROUTEFI_BEST_REFRESH_SUPERSEDED');
        quote = discovery.quote;
      }
      if (quote.ok && cachedRoute && requestRouteFiBestRefreshBand(cachedRoute, quote) !== undefined) {
        const refreshEntry = cachedRoute;
        void discoverBest()
          .then((outcome) => {
            if (outcome.status === 'completed' && !outcome.quote?.ok) throw new Error('ROUTEFI_BEST_REFRESH_FAILED');
          })
          .catch(() => noteRouteFiBestRefreshFailure(refreshEntry));
      }
    } catch (error) {
      if (__DEV_EVENT_LOG__) {
        logDevEvent('quote', 'routefi:error', () => ({
          chainId: context.chainId,
          quoteSide: context.quoteSide,
          tokenIn: context.inputToken.address,
          tokenOut: context.outputToken.address,
          requestKey: options.requestKey,
          durationMs: Math.round(now() - startedAt),
          error: error instanceof Error ? error.message : String(error),
        }));
      }
      throw error;
    }

    if (!quote.ok || !quote.route.legs.length) {
      const reason = quote.ok ? 'QUOTE_ROUTE_INVALID' : readQuoteFailureReason(quote);
      if (__DEV_EVENT_LOG__) {
        logDevEvent('quote', 'routefi:error', () => ({
          chainId: context.chainId,
          quoteSide: context.quoteSide,
          tokenIn: context.inputToken.address,
          tokenOut: context.outputToken.address,
          requestKey: options.requestKey,
          durationMs: Math.round(now() - startedAt),
          error: reason,
        }));
      }
      throw new Error(reason);
    }

    const result = buildRouteFiQuoteResultFromRaw({
      context,
      requestKey: options.requestKey,
      quote,
    });
    if (__DEV_EVENT_LOG__) {
      logDevEvent('quote', 'routefi:end', () => ({
        chainId: context.chainId,
        quoteSide: context.quoteSide,
        tokenIn: context.inputToken.address,
        tokenOut: context.outputToken.address,
        requestKey: options.requestKey,
        amountIn: quote.amountIn.toString(),
        amountOut: quote.amountOut.toString(),
        legCount: quote.route.legs.length,
        durationMs: Math.round(now() - startedAt),
      }));
    }

    return result;
  }
}

async function quoteViaDirectRpc(
  chainId: number,
  quoteEngine: Address,
  functionName: QuoteFunctionName | RouteQuoteFunctionName,
  params: QuoteParams,
  slippageBps: number,
  route?: RouteFiOnchainRoute,
): Promise<RouteFiOnchainQuoteResult> {
  const args = route ? [params, route, slippageBps] as const : [params, slippageBps] as const;
  const callData = encodeFunctionData({
    abi: QUOTE_ENGINE_ABI,
    functionName,
    args,
  });
  const result = await createRouteFiQuoteRpcClient(chainId).call({
    to: quoteEngine,
    data: callData,
    batch: false,
  });
  if (!result.data) throw new Error('ROUTEFI_RPC_EMPTY_RESULT');
  return decodeFunctionResult({
    abi: QUOTE_ENGINE_ABI,
    functionName,
    data: result.data,
  }) as RouteFiOnchainQuoteResult;
}

function buildRequestedQuoteParams(context: QuoteRequestContext): QuoteParams {
  const exactInput = context.quoteSide === 'exactIn';
  return {
    tokenIn: context.inputToken.address,
    tokenOut: context.outputToken.address,
    amountIn: exactInput ? BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals)) : 0n,
    amountOut: exactInput ? 0n : BigInt(decimalToUnits(context.receiveAmount, context.outputToken.decimals)),
    feeMode: resolveOnchainFeeMode(context),
  };
}

function buildQuoteParams(context: QuoteRequestContext): QuoteParams {
  const requested = buildRequestedQuoteParams(context);
  if (!isRouteFiTaxCompensatedExactOutput(context)) return requested;
  return {
    ...requested,
    amountOut: grossUpRouteFiExactOutput(requested.amountOut, context.exactOutTaxBps),
  };
}

function resolveOnchainFeeMode(context: QuoteRequestContext): FeeMode {
  const inferred = inferOnchainFeeMode(context.chainId, context.inputToken.address, context.outputToken.address);
  if (context.feeMode === 'FROM_OUTPUT') return FeeMode.FROM_OUTPUT;
  return inferred;
}

export function buildRouteFiQuoteReadItem(input: {
  context: QuoteRequestContext;
  route?: RouteFiOnchainRoute;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<RouteFiOnchainQuoteResult> {
  const config = getRouteFiOnchainConfig(input.context.chainId);
  if (!config.enabled) throw new QuoteUnsupportedError(config.reason);
  const params = buildQuoteParams(input.context);
  const functionName = input.route
    ? input.context.quoteSide === 'exactIn' ? 'quoteRouteExactInput' : 'quoteRouteExactOutput'
    : input.context.quoteSide === 'exactIn' ? 'quoteBestExactInput' : 'quoteBestExactOutput';
  const args = input.route
    ? [params, input.route, input.context.slippageBps] as const
    : [params, input.context.slippageBps] as const;
  return {
    id: input.id ?? 'routefi.quote',
    target: config.contracts.quoteEngine,
    allowFailure: input.allowFailure ?? false,
    callData: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName,
      args,
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: QUOTE_ENGINE_ABI,
      functionName,
      data: returnData,
    }) as RouteFiOnchainQuoteResult,
  };
}

export function buildRouteFiQuoteResultFromRaw(input: {
  context: QuoteRequestContext;
  requestKey: string;
  quote: RouteFiOnchainQuoteResult;
}): QuoteResult {
  if (!input.quote.ok) throw new Error(readQuoteFailureReason(input.quote));
  if (!input.quote.route.legs.length) throw new Error('QUOTE_ROUTE_INVALID');
  const quoteParams = buildQuoteParams(input.context);
  const requestedParams = buildRequestedQuoteParams(input.context);
  const exactOutputCompatibility = buildExactOutputCompatibility(
    input.context,
    requestedParams,
    quoteParams,
    input.quote,
  );
  // QuoteEngine 仍用补税后的 Exact Output 发现/刷新固定 Route；提交快照把该 quote 的
  // maxAmountIn 冻结成 Exact Input，最终硬 minOut 由 compatibility 保存的用户原始目标提供。
  const params = exactOutputCompatibility
    ? { ...quoteParams, amountIn: input.quote.maxAmountIn, amountOut: 0n }
    : quoteParams;
  const previewRequest = buildOnchainPreviewRequest(input.context, requestedParams);
  const config = getRouteFiOnchainConfig(input.context.chainId);
  if (!config.enabled) throw new QuoteUnsupportedError(config.reason);
  const routeLabel = buildRouteFiRouteLabel(input.quote.route.legs, config);
  const routeProtocols = buildRouteFiProtocolLabels(input.quote.route.legs, config);
  const displayedAmountOutMin = input.context.quoteSide === 'exactIn'
    ? computeExactInputAmountOutMin(
        input.quote.amountOut,
        input.context.slippageBps,
      )
    : undefined;
  const preview = buildOnchainPreview(
    input.requestKey,
    previewRequest,
    input.quote,
    routeLabel,
    routeProtocols,
    displayedAmountOutMin,
    exactOutputCompatibility,
  );
  const raw: RouteFiOnchainRawQuote = {
    params,
    quote: input.quote,
    config,
    exactOutputCompatibility,
  };
  return {
    sourceId: 'routefi',
    presentation: describeRouteFiTrade(raw),
    requestKey: input.requestKey,
    inputAmount: exactOutputCompatibility
      ? input.quote.maxAmountIn.toString()
      : input.quote.amountIn.toString(),
    outputAmount: exactOutputCompatibility
      ? exactOutputCompatibility.requestedAmountOut.toString()
      : input.quote.amountOut.toString(),
    routeLabel,
    routeTokens: buildRouteTokens(input.quote.route, params),
    dexType: routeLabel,
    minReceiveAmount: displayedAmountOutMin?.toString(),
    maxPayAmount: input.context.quoteSide === 'exactOut' && !exactOutputCompatibility
      ? input.quote.maxAmountIn.toString()
      : undefined,
    fixedPayAmount: exactOutputCompatibility ? input.quote.maxAmountIn.toString() : undefined,
    previewRequest,
    preview,
    raw,
  };
}

function toPreviewFeeMode(mode: FeeMode): PreviewFeeMode {
  if (mode === FeeMode.FROM_INPUT) return 'FROM_INPUT';
  if (mode === FeeMode.FROM_OUTPUT) return 'FROM_OUTPUT';
  return 'FROM_OUTPUT_CONVERT';
}

function buildOnchainPreviewRequest(context: QuoteRequestContext, params: QuoteParams): PreviewRequest {
  const request: PreviewRequest = {
    chainId: context.chainId,
    tokenIn: params.tokenIn,
    tokenOut: params.tokenOut,
    quoteSide: toPreviewQuoteSide(context.quoteSide),
    slippageBps: context.slippageBps,
    feeMode: toPreviewFeeMode(params.feeMode),
    feeConfigVersion: context.feeConfigVersion,
    exactOutTaxBps: context.exactOutTaxBps,
    user: context.account,
  };

  if (context.quoteSide === 'exactIn') request.amountIn = params.amountIn.toString();
  else request.amountOut = params.amountOut.toString();
  return request;
}

function buildOnchainPreview(
  requestKey: string,
  request: PreviewRequest,
  quote: RouteFiOnchainQuoteResult,
  routeLabel: string,
  routeProtocols: string[],
  displayedAmountOutMin?: bigint,
  exactOutputCompatibility?: RouteFiExactOutputCompatibility,
): PreviewQuote {
  const exactInput = request.quoteSide === 'EXACT_INPUT';
  return {
    previewQuoteId: `onchain-${requestKey}`,
    routeSnapshotKey: quote.route.routeHash,
    quoteSide: request.quoteSide,
    expectedAmountOut: exactInput ? quote.amountOut.toString() : undefined,
    amountOutMin: exactInput ? displayedAmountOutMin?.toString() : undefined,
    requiredAmountIn: exactInput
      ? quote.amountIn.toString()
      : exactOutputCompatibility
        ? quote.maxAmountIn.toString()
        : undefined,
    maxAmountIn: exactInput || exactOutputCompatibility ? undefined : quote.maxAmountIn.toString(),
    requestedAmountOut: exactInput
      ? undefined
      : exactOutputCompatibility?.requestedAmountOut.toString() ?? quote.amountOut.toString(),
    rawExpectedAmountOut: quote.amountOut.toString(),
    route: buildPreviewRoute(quote.route, buildRouteTokens(quote.route, request), routeLabel, routeProtocols, request.chainId),
    source: 'routefi-onchain',
  };
}

function buildExactOutputCompatibility(
  context: QuoteRequestContext,
  requestedParams: QuoteParams,
  quoteParams: QuoteParams,
  quote: RouteFiOnchainQuoteResult,
): RouteFiExactOutputCompatibility | undefined {
  if (!isRouteFiTaxCompensatedExactOutput(context)) return undefined;
  if (quote.maxAmountIn <= 0n) throw new Error('ROUTEFI_EXACT_OUTPUT_FIXED_INPUT_INVALID');
  if (quoteParams.amountOut < requestedParams.amountOut || quote.amountOut < quoteParams.amountOut) {
    throw new Error('ROUTEFI_EXACT_OUTPUT_GROSS_QUOTE_INVALID');
  }
  return {
    mode: 'tax-compensated-exact-input',
    requestedAmountOut: requestedParams.amountOut,
    grossAmountOut: quoteParams.amountOut,
    taxBps: context.exactOutTaxBps,
    marketSlippageBps: context.slippageBps,
  };
}

function buildPreviewRoute(route: RouteFiOnchainRoute, path: string[], label: string, protocols: string[], chainId: number): RouteInfo {
  const config = getRouteFiOnchainConfig(chainId);
  return {
    label,
    path,
    protocols,
    poolAddress: route.legs[0]?.pool,
    legs: route.legs,
    advancedDetails: buildRouteFiAdvancedRouteDetails(route, config.enabled ? config : undefined),
  };
}

function buildRouteTokens(route: RouteFiOnchainRoute, fallback: Pick<PreviewRequest, 'tokenIn' | 'tokenOut'>): string[] {
  if (!route.legs.length) return [fallback.tokenIn, fallback.tokenOut];
  const [firstLeg] = route.legs;
  const path = [firstLeg.tokenIn, ...route.legs.map((leg) => leg.tokenOut)];
  return path.length >= 2 ? path : [fallback.tokenIn, fallback.tokenOut];
}

function readQuoteFailureReason(quote: RouteFiOnchainQuoteResult): string {
  // 失败 quote 不能进入交易路径；优先把 bytes32 原因转成稳定业务 code。
  return decodeQuoteFailureReason(quote.reason) ?? 'QUOTE_FAILED';
}

function isUsableFixedRouteQuote(
  quote: RouteFiOnchainQuoteResult,
  route: RouteFiOnchainRoute,
): boolean {
  return quote.ok && quote.route.legs.length > 0 && quote.route.routeHash === route.routeHash;
}
