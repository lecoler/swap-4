import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { decimalToUnits } from '../../../../shared/amount';
import { QUOTE_ENGINE_ABI } from '../routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import {
  grossUpRouteFiExactOutput,
  isRouteFiTaxCompensatedExactOutput,
} from '../routefi/onchain/exact-output-compat';
import { FeeMode, inferOnchainFeeMode } from '../routefi/onchain/fee-mode';
import { buildRouteFiProtocolLabels, buildRouteFiRouteLabel } from '../routefi/onchain/protocol-label';
import { decodeQuoteFailureReason } from '../routefi/onchain/quote-failure-reason';
import { buildRouteFiAdvancedRouteDetails } from '../routefi/onchain/route-details';
import { describeRouteFiTrade } from '../routefi/onchain/trade-presentation';
import type {
  QuoteParams,
  RouteFiExactOutputCompatibility,
  RouteFiOnchainQuoteResult,
  RouteFiOnchainRawQuote,
  RouteFiOnchainRoute,
} from '../routefi/onchain/types';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { FeeMode as PreviewFeeMode, PreviewQuote, PreviewRequest, RouteInfo } from '../trading/types';
import { computeExactInputAmountOutMin } from './exact-input-min-receive';
import type { QuoteRequestContext, QuoteResult } from './quote-source';
import { QuoteUnsupportedError, toPreviewQuoteSide } from './quote-source';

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
