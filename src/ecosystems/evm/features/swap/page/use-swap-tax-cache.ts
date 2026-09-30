import { useRef } from 'preact/hooks';
import {
  dynamicSlippageSnapshot,
  validInputCostBps,
  type DynamicSlippageResolutionView,
  type DynamicSlippageSnapshotView,
} from '../../../domains/quotes/dynamic-slippage';
import { validTaxBps } from '../../../domains/trading/tax-evidence';
import type { AutoSlippageState } from './auto-slippage';

interface TaxCache {
  contextKey: string;
  executionKey?: string;
  account?: DynamicSlippageSnapshotView;
  base?: AutoSlippageState;
}

/** 会话内只复用税率；新金额的报价、到账数量、授权和交易载荷仍由当前请求生成。 */
export function useSwapTaxCache(input: {
  contextKey: string;
  executionKey?: string;
  frozen?: boolean;
  account: DynamicSlippageResolutionView;
  base: AutoSlippageState;
}): { account: DynamicSlippageResolutionView; base: AutoSlippageState } {
  const cacheRef = useRef<TaxCache>({ contextKey: '' });
  if (!input.contextKey
    || input.contextKey !== cacheRef.current.contextKey
    || (input.executionKey && cacheRef.current.executionKey
      && input.executionKey !== cacheRef.current.executionKey)) {
    cacheRef.current = { contextKey: input.contextKey, executionKey: input.executionKey };
  }
  const cache = cacheRef.current;
  if (!input.contextKey) return { account: input.account, base: input.base };
  if (input.executionKey) cache.executionKey = input.executionKey;
  const cachedTotalTax = cache.base?.evidence && cache.base.evidence.source !== 'third-party';
  const incomingTotalTax = input.base.evidence && input.base.evidence.source !== 'third-party';
  if (input.base.available && (!input.frozen || input.base.blocked)
    && (incomingTotalTax || !cachedTotalTax)) cache.base = input.base;
  const base = cache.base ?? input.base;
  if (input.account.status === 'blocked') {
    cache.account = undefined;
    return { account: input.account, base };
  }
  const snapshot = dynamicSlippageSnapshot(input.account);
  const validCost = validInputCostBps(snapshot?.inputCostBps);
  if (snapshot && (validTaxBps(snapshot.dynamicDeductionBps) || validCost) && (!input.frozen || !cache.account)) {
    // 显式投影，绝不把引擎快照中的旧 amountOut、plan 或 calldata 带进缓存。
    cache.account = {
      identity: snapshot.identity,
      dynamicDeductionBps: snapshot.dynamicDeductionBps,
      ...(validCost ? { inputCostBps: snapshot.inputCostBps } : {}),
      ...(snapshot.taxBasis ? { taxBasis: snapshot.taxBasis } : {}),
      marketBufferBps: snapshot.marketBufferBps,
      accountAutoSlippageBps: snapshot.accountAutoSlippageBps,
    };
    return { account: input.account, base };
  }
  if (!cache.account) return { account: input.account, base };
  return {
    account: {
      status: input.account.status === 'unavailable' ? 'unavailable' : 'pending',
      identity: 'identity' in input.account ? input.account.identity : input.contextKey,
      lastKnownGood: cache.account,
    },
    base,
  };
}
