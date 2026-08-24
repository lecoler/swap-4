import type { QuoteRequestContext } from '../../../quotes/quote-source';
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
}

let retainedDiagnosticContextKey = '';
let retainedDiagnostic: string | undefined;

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
  }
  if (nextDiagnostic) retainedDiagnostic = nextDiagnostic;
  return retainedDiagnostic;
}

export function clearUnifiedV7DevelopmentDiagnosticForTests(): void {
  retainedDiagnosticContextKey = '';
  retainedDiagnostic = undefined;
}

function routeHashFor(
  side: QuoteRequestContext['quoteSide'],
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan,
): `0x${string}` {
  return side === 'exactIn'
    ? (plan as UnifiedExecutionPlan).mainRoute.routeHash
    : (plan as UnifiedExactOutputPlan).executionPlan.mainRoute.routeHash;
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
      `请求 tokenIn=${request.tokenIn} tokenOut=${request.tokenOut} amountIn=${request.amountIn} slippageBps=${request.slippageBps}`,
      `采用 ${selected.label} routeHash=${selectedHash} expectedUserAmountOut=${selectedAmount}`,
      `丢弃 ${discarded.label} routeHash=${discardedHash} expectedUserAmountOut=${discardedAmount}`,
      `原始数量差值=${selectedAmount - discardedAmount}`,
    ].join('\n');
  }
  const selectedAmount = (selected.plan as UnifiedExactOutputPlan).requiredAmountIn;
  const discardedAmount = (discarded.plan as UnifiedExactOutputPlan).requiredAmountIn;
  if (selectedAmount === discardedAmount || !('amountOut' in request)) return undefined;
  return [
    '[Unified 开发诊断] 已丢弃非最优报价：Exact Output',
    `请求 tokenIn=${request.tokenIn} tokenOut=${request.tokenOut} amountOut=${request.amountOut} slippageBps=${request.slippageBps}`,
    `采用 ${selected.label} routeHash=${selectedHash} requiredAmountIn=${selectedAmount}`,
    `丢弃 ${discarded.label} routeHash=${discardedHash} requiredAmountIn=${discardedAmount}`,
    `原始数量差值=${discardedAmount - selectedAmount}`,
  ].join('\n');
}
