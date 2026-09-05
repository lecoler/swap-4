import { buildHandlerPriceCacheKey } from '../../../domains/handler/handler-price-cache-key';
import { buildHandlerPriceContextKey } from '../../../domains/handler/handler-price-context';
import { HandlerTokenPriceClient } from '../../../domains/handler/handler-token-price-client';
import { getCachedPrices, setCachedPrices } from '../../../domains/market/price-cache';
import { isUnifiedSwapChain } from '../../../domains/unified/core/chain-engine';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import {
  buildSwapAllowanceContextKey,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshotQuietly,
  shouldPeriodicallyRefreshSwapAllowance,
} from '../../../domains/wallet/swap-allowance-snapshot';
import { createSelectedWalletPublicClient } from '../../../domains/wallet/wallet-client';
import type { SwapRefreshEffectInput, SwapRefreshRuntimeControl } from './swap-refresh-types';
const handlerPriceClient = new HandlerTokenPriceClient();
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
  if (!input.hasActiveAmount || !input.activePriceTokens.length || !input.tokenPriceKey)
    return;
  // 报价按链出块周期刷新，但 USD 市价只用于 UI 和价格影响展示。命中新鲜缓存时
  // 不再调用 PriceLens，避免同一条 V7 路径每个报价周期都重复询价并反写 Route 缓存。
  const unifiedRuntime = isUnifiedSwapChain(input.chainId);
  const unifiedRaw = isUnifiedV7RawQuote(input.quoteResult?.raw) ? input.quoteResult.raw : undefined;
  const unifiedRouteHash = unifiedRaw?.executionPlan.mainRoute.routeHash;
  const unifiedPriceCacheKey = unifiedRuntime && unifiedRouteHash
    ? `${input.tokenPriceKey}|pair-route:${unifiedRouteHash.toLowerCase()}`
    : input.tokenPriceKey;
  if (unifiedRuntime && getCachedPrices(unifiedPriceCacheKey))
    return;
  try {
    input.setPriceRefreshKey((key) => key + 1);
    const quoteResult = input.quoteResult;
    const cacheKey = unifiedRuntime
      ? unifiedPriceCacheKey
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
