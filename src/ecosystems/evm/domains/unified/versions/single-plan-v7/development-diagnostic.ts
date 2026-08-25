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
  source: UnifiedV7QuoteCandidateSource;
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
  recheck?: {
    status: 'success';
    plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
  } | {
    status: 'failed';
    reason: string;
  };
}

export type UnifiedV7QuoteCandidateSource = 0 | 1 | 2 | 3;

export interface UnifiedV7DiscardedQuoteComparison {
  side: QuoteRequestContext['quoteSide'];
  selected: UnifiedV7QuoteCandidateDiagnostic;
  discarded: UnifiedV7QuoteCandidateDiagnostic;
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest;
  inputToken: Pick<Token, 'address' | 'symbol' | 'decimals'>;
  outputToken: Pick<Token, 'address' | 'symbol' | 'decimals'>;
  tokenSymbols: Readonly<Record<string, string>>;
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
    return comparison.inputToken.symbol;
  }
  if (address.toLowerCase() === comparison.outputToken.address.toLowerCase()) {
    return comparison.outputToken.symbol;
  }
  return comparison.tokenSymbols[address.toLowerCase()] ?? address;
}

function tokenAmount(
  raw: bigint,
  token: UnifiedV7DiscardedQuoteComparison['inputToken'],
): string {
  return `${unitsToDecimal(raw.toString(), token.decimals)} ${token.symbol}`;
}

function candidateSourceLabel(source: UnifiedV7QuoteCandidateSource): string {
  if (source === 0) return '缓存路径报价';
  if (source === 1) return '最新合约方报价';
  if (source === 2) return '缓存路径报价（合约返回新路径）';
  return '缓存路径报价（滑点保护）';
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
    `丢弃来源：${candidateSourceLabel(candidate.source)}`,
    `丢弃路径：${pathTokens.map((address) => tokenLabel(address, comparison)).join(' → ')}`,
  ];
  legs.forEach((leg, index) => {
    details.push(
      `池子 ${index + 1}（${tokenLabel(leg.tokenIn, comparison)} → ${tokenLabel(leg.tokenOut, comparison)}）：${leg.pool}`,
    );
  });
  return details;
}

function diagnosticAmount(
  side: QuoteRequestContext['quoteSide'],
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): bigint {
  return side === 'exactIn'
    ? (plan as UnifiedExecutionPlan).expectedUserAmountOut
    : (plan as UnifiedExactOutputPlan).requiredAmountIn;
}

function recheckedAmount(
  comparison: UnifiedV7DiscardedQuoteComparison,
): string {
  const recheck = comparison.discarded.recheck;
  if (!recheck) return '未执行';
  if (recheck.status === 'failed') return `复查失败（${recheck.reason}）`;
  const token = comparison.side === 'exactIn' ? comparison.outputToken : comparison.inputToken;
  return tokenAmount(diagnosticAmount(comparison.side, recheck.plan), token);
}

function errorReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim().slice(0, 120) || '未知错误';
}

export async function recheckUnifiedV7DiscardedQuoteComparisons(
  comparisons: UnifiedV7DiscardedQuoteComparison[],
  recheck: (
    comparison: UnifiedV7DiscardedQuoteComparison,
  ) => Promise<UnifiedExecutionPlan | UnifiedExactOutputPlan>,
): Promise<void> {
  await Promise.all(comparisons.map(async (comparison) => {
    if (routeHashFor(comparison.side, comparison.selected.plan).toLowerCase()
      === routeHashFor(comparison.side, comparison.discarded.plan).toLowerCase()) return;
    try {
      const plan = await recheck(comparison);
      if (routeHashFor(comparison.side, plan).toLowerCase()
        !== routeHashFor(comparison.side, comparison.discarded.plan).toLowerCase()) {
        comparison.discarded.recheck = { status: 'failed', reason: '固定路径复查返回了不同路径' };
        return;
      }
      comparison.discarded.recheck = { status: 'success', plan };
    } catch (error) {
      comparison.discarded.recheck = { status: 'failed', reason: errorReason(error) };
    }
  }));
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
      ...candidateRouteDetails(discarded, comparison),
      `报价数量：${tokenAmount(discardedAmount, comparison.outputToken)}`,
      `实际报价数量（固定路径复查）：${recheckedAmount(comparison)}`,
    ].join('\n');
  }
  const selectedAmount = (selected.plan as UnifiedExactOutputPlan).requiredAmountIn;
  const discardedAmount = (discarded.plan as UnifiedExactOutputPlan).requiredAmountIn;
  if (selectedAmount === discardedAmount || !('amountOut' in request)) return undefined;
  return [
    '[Unified 开发诊断] 已丢弃非最优报价：Exact Output',
    ...candidateRouteDetails(discarded, comparison),
    `报价数量：${tokenAmount(discardedAmount, comparison.inputToken)}`,
    `实际报价数量（固定路径复查）：${recheckedAmount(comparison)}`,
  ].join('\n');
}
