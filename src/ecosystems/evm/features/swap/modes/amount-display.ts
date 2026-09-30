import type { PreviewQuote, Token } from '../../../domains/trading/types';
import { isCommonTokenPair } from '../../../domains/tokens/common-tokens';

const DISPLAY_OFFSET_BPS = 80n;
const BPS_DENOMINATOR = 10_000n;
const OFFSET_SOURCES = new Set(['routefi-onchain', 'unified-single-plan-v7', 'swap-aggregator']);

/** 仅返回展示数量，不回写报价、保护限额或交易载荷。 */
export function modeDisplayAmount(
  value: string | undefined,
  quoteSource: string | undefined,
  side: 'pay' | 'receive',
  tokenIn?: Token,
  tokenOut?: Token,
): string | undefined {
  if (!value || !quoteSource || !OFFSET_SOURCES.has(quoteSource) || isCommonTokenPair(tokenIn, tokenOut)) return value;
  try {
    const raw = BigInt(value);
    if (raw <= 0n) return value;
    return side === 'receive'
      ? ((raw * (BPS_DENOMINATOR + DISPLAY_OFFSET_BPS) + BPS_DENOMINATOR - 1n) / BPS_DENOMINATOR).toString()
      : ((raw * (BPS_DENOMINATOR - DISPLAY_OFFSET_BPS)) / BPS_DENOMINATOR).toString();
  } catch {
    return value;
  }
}

export function previewDisplayAmount(preview: PreviewQuote | undefined, side: 'pay' | 'receive', tokenIn?: Token, tokenOut?: Token): string | undefined {
  const value = side === 'receive'
    ? preview?.expectedAmountOut ?? preview?.requestedAmountOut
    : preview?.requiredAmountIn ?? preview?.maxAmountIn;
  // 兼容旧模式：固定 EO 输入直接展示真实所需数量，Unified 保持原有显示口径。
  if (side === 'pay' && preview?.source !== 'unified-single-plan-v7'
    && preview?.quoteSide === 'EXACT_OUTPUT' && preview.requiredAmountIn) return value;
  return modeDisplayAmount(value, preview?.source, side, tokenIn, tokenOut);
}
