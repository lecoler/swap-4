import type { QuoteRequestContext } from '../../../quotes/quote-source';
import type { Token } from '../../../routefi/types';
import type { RouteFiOnchainRoute } from '../../../routefi/onchain/types';
import { unitsToDecimal } from '../../../../../../shared/amount';
import type {
  UnifiedExactInputRequest,
  UnifiedExactOutputPlan,
  UnifiedExactOutputRequest,
  UnifiedExecutionPlan,
} from '../../core/types';

export interface UnifiedV7QuoteCandidateDiagnostic {
  label: string;
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
}

export interface UnifiedV7DiscardedQuoteComparison {
  side: QuoteRequestContext['quoteSide'];
  selected: UnifiedV7QuoteCandidateDiagnostic;
  discarded: UnifiedV7QuoteCandidateDiagnostic;
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest;
  inputToken: Pick<Token, 'address' | 'symbol' | 'decimals'>;
  outputToken: Pick<Token, 'address' | 'symbol' | 'decimals'>;
}

let retainedDiagnosticContextKey = '';
let retainedDiagnostic: string | undefined;
let dismissedDiagnostic: string | undefined;

export const UNIFIED_V7_DEVELOPMENT_DIAGNOSTIC_EVENT = 'unified-v7-development-diagnostic-event';

function publishRetainedDiagnostic(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<string | undefined>(
    UNIFIED_V7_DEVELOPMENT_DIAGNOSTIC_EVENT,
    { detail: retainedDiagnostic },
  ));
}

/**
 * 开发环境专用：周期报价没有产生新诊断时保留上一条，避免合约调试信息
 * 被下一次正常刷新立即冲掉；Route identity 变化时自动清空。
 */
export function retainUnifiedV7DevelopmentDiagnostic(
  contextKey: string,
  nextDiagnostic?: string,
): string | undefined {
  if (retainedDiagnosticContextKey !== contextKey) {
    retainedDiagnosticContextKey = contextKey;
    retainedDiagnostic = undefined;
    dismissedDiagnostic = undefined;
  }
  if (nextDiagnostic && nextDiagnostic !== dismissedDiagnostic) retainedDiagnostic = nextDiagnostic;
  publishRetainedDiagnostic();
  return retainedDiagnostic;
}

export function getRetainedUnifiedV7DevelopmentDiagnostic(): string | undefined {
  return retainedDiagnostic;
}

export function dismissUnifiedV7DevelopmentDiagnostic(message: string): void {
  dismissedDiagnostic = message;
  if (retainedDiagnostic === message) retainedDiagnostic = undefined;
  publishRetainedDiagnostic();
}

export function isUnifiedV7DevelopmentDiagnosticDismissed(message: string): boolean {
  return dismissedDiagnostic === message;
}

export function clearUnifiedV7DevelopmentDiagnosticForTests(): void {
  retainedDiagnosticContextKey = '';
  retainedDiagnostic = undefined;
  dismissedDiagnostic = undefined;
  publishRetainedDiagnostic();
}

function routeHashFor(
  side: QuoteRequestContext['quoteSide'],
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): `0x${string}` {
  return side === 'exactIn'
    ? (plan as UnifiedExecutionPlan).mainRoute.routeHash
    : (plan as UnifiedExactOutputPlan).executionPlan.mainRoute.routeHash;
}

function routeFor(
  side: QuoteRequestContext['quoteSide'],
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): RouteFiOnchainRoute {
  return side === 'exactIn'
    ? (plan as UnifiedExecutionPlan).mainRoute
    : (plan as UnifiedExactOutputPlan).executionPlan.mainRoute;
}

function tokenLabel(
  address: string,
  comparison: UnifiedV7DiscardedQuoteComparison,
): string {
  if (address.toLowerCase() === comparison.inputToken.address.toLowerCase()) {
    return `${comparison.inputToken.symbol}(${address})`;
  }
  if (address.toLowerCase() === comparison.outputToken.address.toLowerCase()) {
    return `${comparison.outputToken.symbol}(${address})`;
  }
  return address;
}

function tokenAmount(
  raw: bigint,
  token: UnifiedV7DiscardedQuoteComparison['inputToken'],
): string {
  return `${unitsToDecimal(raw.toString(), token.decimals)} ${token.symbol}（raw=${raw}，decimals=${token.decimals}）`;
}

function candidateRouteDetails(
  candidate: UnifiedV7QuoteCandidateDiagnostic,
  comparison: UnifiedV7DiscardedQuoteComparison,
): string[] {
  const route = routeFor(comparison.side, candidate.plan);
  const legs = route.legs ?? [];
  const pathTokens = legs.length
    ? [legs[0]!.tokenIn, ...legs.map((leg) => leg.tokenOut)]
    : [comparison.inputToken.address, comparison.outputToken.address];
  const details = [
    `${candidate.label} routeHash=${route.routeHash}`,
    `路径=${pathTokens.map((address) => tokenLabel(address, comparison)).join(' → ')}`,
  ];
  legs.forEach((leg, index) => {
    details.push(
      `  leg#${index + 1}: ${tokenLabel(leg.tokenIn, comparison)} → ${tokenLabel(leg.tokenOut, comparison)}; `
      + `protocolType=${leg.protocolType}; venueKey=${leg.venueKey}; pool=${leg.pool}; fee=${leg.fee}; poolHops=${leg.poolHops}; adapter=${leg.adapter}`,
    );
  });
  return details;
}

export function buildUnifiedV7DiscardedQuoteDiagnostic(
  comparison: UnifiedV7DiscardedQuoteComparison,
): string | undefined {
  const { side, selected, discarded, request } = comparison;
  const selectedHash = routeHashFor(side, selected.plan);
  const discardedHash = routeHashFor(side, discarded.plan);
  if (selectedHash.toLowerCase() === discardedHash.toLowerCase()) return undefined;
  if (side === 'exactIn') {
    const selectedAmount = (selected.plan as UnifiedExecutionPlan).expectedUserAmountOut;
    const discardedAmount = (discarded.plan as UnifiedExecutionPlan).expectedUserAmountOut;
    if (selectedAmount === discardedAmount || !('amountIn' in request)) return undefined;
    return [
      '[Unified 开发诊断] 已丢弃非最优报价：Exact Input',
      `请求=${tokenAmount(request.amountIn, comparison.inputToken)}；slippageBps=${request.slippageBps}`,
      '采用报价：',
      ...candidateRouteDetails(selected, comparison),
      `预估到账=${tokenAmount(selectedAmount, comparison.outputToken)}`,
      '丢弃报价：',
      ...candidateRouteDetails(discarded, comparison),
      `预估到账=${tokenAmount(discardedAmount, comparison.outputToken)}`,
      `到账差值=${tokenAmount(selectedAmount - discardedAmount, comparison.outputToken)}`,
    ].join('\n');
  }
  const selectedAmount = (selected.plan as UnifiedExactOutputPlan).requiredAmountIn;
  const discardedAmount = (discarded.plan as UnifiedExactOutputPlan).requiredAmountIn;
  if (selectedAmount === discardedAmount || !('amountOut' in request)) return undefined;
  return [
    '[Unified 开发诊断] 已丢弃非最优报价：Exact Output',
    `请求到账=${tokenAmount(request.amountOut, comparison.outputToken)}；slippageBps=${request.slippageBps}`,
    '采用报价：',
    ...candidateRouteDetails(selected, comparison),
    `所需支付=${tokenAmount(selectedAmount, comparison.inputToken)}`,
    '丢弃报价：',
    ...candidateRouteDetails(discarded, comparison),
    `所需支付=${tokenAmount(discardedAmount, comparison.inputToken)}`,
    `支付差值=${tokenAmount(discardedAmount - selectedAmount, comparison.inputToken)}`,
  ].join('\n');
}
