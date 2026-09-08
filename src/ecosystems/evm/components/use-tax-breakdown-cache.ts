import { useRef } from 'preact/hooks';
import type { TaxBreakdownView, TokenTaxPillsView } from '../../../shared/components/swap/tax-view';

function retainTokenTaxes(current: TokenTaxPillsView, previous?: TokenTaxPillsView): TokenTaxPillsView {
  const transferTaxBps = current.transferTaxBps ?? previous?.transferTaxBps;
  return {
    ...current,
    buyTaxBps: current.buyTaxBps ?? previous?.buyTaxBps,
    sellTaxBps: current.sellTaxBps ?? previous?.sellTaxBps,
    transferTaxBps,
    transferLoading: transferTaxBps === undefined && current.transferLoading,
    transferUnavailable: transferTaxBps === undefined && current.transferUnavailable,
  };
}

/** 只保存展示百分比；金额、路线刷新不会清空明细，也不会使旧报价成为可执行报价。 */
export function useTaxBreakdownCache(input: {
  contextKey: string;
  tokenContextKey: string;
  tokenInAddress?: string;
  tokenOutAddress?: string;
  executionKey?: string;
  breakdown: TaxBreakdownView;
  blocked?: boolean;
}): TaxBreakdownView {
  const cache = useRef<{
    contextKey: string;
    executionKey?: string;
    breakdown?: TaxBreakdownView;
  }>({ contextKey: input.contextKey });
  const tokenCache = useRef<{
    contextKey: string;
    executionKey?: string;
    taxes: Map<string, TokenTaxPillsView>;
  }>({ contextKey: input.tokenContextKey, taxes: new Map() });
  if (cache.current.contextKey !== input.contextKey
    || (input.executionKey && cache.current.executionKey && input.executionKey !== cache.current.executionKey)) {
    cache.current = { contextKey: input.contextKey };
  }
  if (input.executionKey) cache.current.executionKey = input.executionKey;
  if (tokenCache.current.contextKey !== input.tokenContextKey
    || (input.executionKey && tokenCache.current.executionKey && input.executionKey !== tokenCache.current.executionKey)) {
    tokenCache.current = { contextKey: input.tokenContextKey, taxes: new Map() };
  }
  if (input.executionKey) tokenCache.current.executionKey = input.executionKey;
  const previous = cache.current.breakdown;
  const current = input.breakdown;
  const retainToken = (address: string | undefined, taxes: TokenTaxPillsView) => {
    if (!address) return taxes;
    const key = address.toLowerCase();
    const merged = retainTokenTaxes(taxes, tokenCache.current.taxes.get(key));
    tokenCache.current.taxes.set(key, merged);
    return merged;
  };
  const breakdown: TaxBreakdownView = {
    totalTaxBps: input.blocked ? current.totalTaxBps : current.totalTaxBps ?? previous?.totalTaxBps,
    pathTaxBps: current.pathTaxBps ?? previous?.pathTaxBps,
    additionalTokenTaxBps: input.blocked ? undefined : current.additionalTokenTaxBps ?? previous?.additionalTokenTaxBps,
    tokenIn: retainToken(input.tokenInAddress, current.tokenIn),
    tokenOut: retainToken(input.tokenOutAddress, current.tokenOut),
  };
  cache.current.breakdown = breakdown;
  return breakdown;
}
