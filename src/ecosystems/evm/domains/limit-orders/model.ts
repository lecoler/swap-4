import { maxUint256 } from 'viem';
import { decimalToUnits, normalizeDecimalInput, unitsToDecimal } from '../../../../shared/amount';
import type { Token } from '../trading/types';
type OrderKind = 'EXACT_INPUT' | 'EXACT_OUTPUT';

export const LIMIT_DURATIONS = [1, 3, 7, 30] as const;
/** 复用表单行情估值作前端门槛，不使用已经格式化的展示文本。 */
export function limitValueStatus(value: number | undefined): 'unknown' | 'below-minimum' | 'ready' {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return 'unknown';
  return value < __BSC_LIMIT_ORDER_MIN_USD__ ? 'below-minimum' : 'ready';
}
export type LimitDuration = typeof LIMIT_DURATIONS[number];
export interface LimitDraft {
  kind: OrderKind;
  quantity: string;
  price: string;
  inverted: boolean;
  priceInverted: boolean;
  /** 美元目标价使用编辑时另一侧币的市价；行情刷新不能改写订单币对比例。 */
  priceQuoteUsd?: string;
  durationDays: LimitDuration;
}
export const emptyLimitDraft = (): LimitDraft => ({
  kind: 'EXACT_INPUT', quantity: '', price: '', inverted: false, priceInverted: false, durationDays: 1,
});
function ratio(value: string, maxLength = 80): [bigint, bigint] {
  if (!/^\d+(\.\d+)?$/.test(value) || value.length > maxLength) throw new Error('INVALID_LIMIT_PRICE');
  const decimals = value.split('.')[1]?.length ?? 0;
  return [BigInt(decimalToUnits(value, decimals)), 10n ** BigInt(decimals)];
}

export function limitPriceRatio(draft: LimitDraft): [bigint, bigint] {
  let [numerator, denominator] = ratio(draft.price);
  if (!numerator) throw new Error('INVALID_LIMIT_PRICE');
  if (draft.priceQuoteUsd !== undefined) {
    const [quoteNumerator, quoteDenominator] = ratio(draft.priceQuoteUsd);
    if (!quoteNumerator) throw new Error('INVALID_LIMIT_PRICE');
    numerator *= quoteDenominator;
    denominator *= quoteNumerator;
  }
  return draft.priceInverted ? [denominator, numerator] : [numerator, denominator];
}

export function limitAmounts(draft: LimitDraft, tokenIn: Token, tokenOut: Token, slippageBps: number) {
  const [p, q] = limitPriceRatio(draft);
  const fixed = BigInt(decimalToUnits(draft.quantity, draft.kind === 'EXACT_INPUT' ? tokenIn.decimals : tokenOut.decimals));
  if (fixed <= 0n || fixed > maxUint256) throw new Error('INVALID_LIMIT_AMOUNT');
  const baseIn = 10n ** BigInt(tokenIn.decimals), baseOut = 10n ** BigInt(tokenOut.decimals);
  if (!Number.isSafeInteger(slippageBps) || slippageBps < 0 || slippageBps >= 10000) throw new Error('INVALID_LIMIT_AMOUNT');
  // 先在精确的币对比例上应用滑点，最后才按代币精度取整，避免低精度币中间取整放大支付额。
  const outScale = p * baseOut * (10000n - BigInt(slippageBps));
  const inScale = q * baseIn * 10000n;
  if (draft.kind === 'EXACT_INPUT') {
    const receive = (fixed * outScale + inScale - 1n) / inScale;
    if (receive > maxUint256) throw new Error('INVALID_LIMIT_AMOUNT');
    return { pay: fixed, receive };
  }
  const pay = fixed * inScale / outScale;
  if (pay <= 0n || pay > maxUint256) throw new Error('INVALID_LIMIT_AMOUNT');
  return { pay, receive: fixed };
}

export function reverseLimitPrice(draft: LimitDraft): LimitDraft {
  // 保留原始有理数，反向展示单独计算；不得把截断后的倒数写回执行条件。
  return { ...draft, inverted: !draft.inverted };
}

/** 仅格式化展示，不把截断结果回写原始订单条件。 */
export function displayLimitUsdPrice(draft: LimitDraft, oppositeMarketUsd: string): string {
  if (draft.inverted === draft.priceInverted) return draft.price;
  const [p, q] = limitPriceRatio(draft);
  const [market, scale] = ratio(oppositeMarketUsd);
  const numerator = market * (draft.inverted ? q : p);
  const denominator = scale * (draft.inverted ? p : q);
  return unitsToDecimal((numerator * 10n ** 72n / denominator).toString(), 72);
}

export function limitPriceAtPercent(marketUsd: string, percent: string): string {
  const negative = percent.startsWith('-');
  const [offset, offsetScale] = ratio(normalizeDecimalInput(percent.replace(/^[+-]/, '')).replace(/\.$/, ''), Infinity);
  const factor = 100n * offsetScale + (negative ? -offset : offset);
  const [market, scale] = ratio(marketUsd);
  const units = market * factor * 10n ** 72n / (scale * 100n * offsetScale);
  return `${units < 0n ? '-' : ''}${unitsToDecimal((units < 0n ? -units : units).toString(), 72)}`;
}

export function limitPricePercent(targetUsd: string, marketUsd: string): string {
  const [target, targetScale] = ratio(targetUsd.replace(/^-/, ''), Infinity), [market, marketScale] = ratio(marketUsd);
  if (!market) throw new Error('INVALID_LIMIT_PRICE');
  const difference = (targetUsd.startsWith('-') ? -target : target) * marketScale - market * targetScale;
  const units = difference * 10000n / (market * targetScale);
  return `${units < 0n ? '-' : '+'}${unitsToDecimal((units < 0n ? -units : units).toString(), 2)}`;
}

export function displayLimitPrice(pay: bigint, receive: bigint, tokenIn: Token, tokenOut: Token): string {
  if (pay <= 0n || receive <= 0n) return '—';
  const value = receive * 10n ** BigInt(tokenIn.decimals) * 10n ** 24n / (pay * 10n ** BigInt(tokenOut.decimals));
  return unitsToDecimal(value.toString(), 24);
}
