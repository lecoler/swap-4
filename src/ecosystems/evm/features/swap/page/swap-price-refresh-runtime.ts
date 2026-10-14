import { buildHandlerPriceCacheKey } from '../../../domains/handler/handler-price-cache-key';
import { buildHandlerPriceContextKey } from '../../../domains/handler/handler-price-context';
import { HandlerTokenPriceClient } from '../../../domains/handler/handler-token-price-client';
import { getCachedPrices, setCachedPrices } from '../../../domains/market/price-cache';
import { isUnifiedSwapChain } from '../../../domains/unified/core/chain-engine';
import {
  buildSwapAllowanceContextKey,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshotQuietly,
  shouldPeriodicallyRefreshSwapAllowance,
} from '../../../domains/wallet/swap-allowance-snapshot';
import { createSelectedWalletPublicClient } from '../../../domains/wallet/wallet-client';
import type { SwapRefreshEffectInput, SwapRefreshRuntimeControl } from './swap-refresh-types';
const handlerPriceClient = new HandlerTokenPriceClient();
export function subscribeSwapPriceChanges(input:SwapRefreshEffectInput, listener:() => void):() => void {
  return handlerPriceClient.subscribePriceChanges(input.chainId, input.activePriceTokens, listener,
    { quoteResult: input.priceQuoteResult ?? input.quoteResult });
}
const allowancePeriodicCheckedAt = new Map<string, number>();
export async function runSwapAllowancePeriodicRefresh(input: SwapRefreshEffectInput, control: Pick<SwapRefreshRuntimeControl, 'isStopped'>): Promise<void> {
  const context = input.allowanceContext;
  if (!input.hasActiveAmount || !input.wallet || !context)
    return;
  if (['approving', 'approvalPending', 'batchSubmitting', 'swapSubmitting'].includes(input.submitAttemptRef.current.phase))
    return;
  const snapshot = getSwapAllowanceSnapshot(context);
  if (!shouldPeriodicallyRefreshSwapAllowance(snapshot, input.approvalMode))
    return;
  const key = buildSwapAllowanceContextKey(context);
  const now = Date.now();
  if (now - (allowancePeriodicCheckedAt.get(key) ?? 0) < input.allowanceRefreshIntervalMs)
    return;
  allowancePeriodicCheckedAt.set(key, now);
  try {
    await refreshSwapAllowanceSnapshotQuietly({
      ...context,
      client: createSelectedWalletPublicClient(input.wallet),
    });
  } catch {
    // 安静周期失败保留最近 ready snapshot；明确失效刷新仍由事件路径负责。
  }
  if (control.isStopped())
    return;
}
export async function runSwapPriceRefreshRuntime(input: SwapRefreshEffectInput, control: Pick<SwapRefreshRuntimeControl, 'isStopped'>): Promise<void> {
  if ((!input.hasActiveAmount && !input.priceQuoteResult) || !input.activePriceTokens.length || !input.tokenPriceKey)
    return;
  // 市价使用当前有效报价（或选币预报价）的池；模式缓存负责路线与状态失效。
  const unifiedRuntime = isUnifiedSwapChain(input.chainId);
  if (unifiedRuntime && getCachedPrices(input.tokenPriceKey))
    return;
  try {
    input.setPriceRefreshKey((key) => key + 1);
    const quoteResult = input.priceQuoteResult ?? input.quoteResult;
    const cacheKey = unifiedRuntime
      ? input.tokenPriceKey
      : buildHandlerPriceCacheKey(input.chainId, input.activePriceTokens, input.knownPricePoolKinds, buildHandlerPriceContextKey(input.chainId, quoteResult));
    const nextPrices = await handlerPriceClient.getTokenPrices(input.chainId, input.activePriceTokens, input.knownPricePoolKinds, { quoteResult });
    if (control.isStopped() || !Object.keys(nextPrices).length)
      return;
    setCachedPrices(input.chainId, cacheKey, nextPrices);
    input.setPrices((current) => Object.keys(nextPrices).every((key) => current[key] === nextPrices[key])
      ? current
      : { ...current, ...nextPrices });
  } catch {
    // USD 价格只用于展示，刷新失败保持当前值，避免扰动交易主流程。
  }
}
