import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Dispatch, StateUpdater } from 'preact/hooks';
import { getSwapRefreshIntervalMs } from '../../../config/quote-lifetime';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import type { HandlerPreparedTaxRoutes } from '../../../domains/handler/handler-types';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { isCommonTokenPair } from '../../../domains/tokens/common-tokens';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { selectionPolicyForMode } from '../modes/standard-mode-policy';
import { useModePathTax } from './use-mode-path-tax';
import {
  isStandardOnchainSwapMode,
  isUnifiedOnchainSwapMode,
} from '../orchestration/local-selection';

const loadHandlerTaxRuntime = /* @__PURE__ */ createLazyModuleLoader(() => import('./handler-tax-runtime'));

function failedHandlerTaxResult(): HandlerTaxResult {
  return {
    status: 'failed',
    buyTaxBps: null,
    sellTaxBps: null,
    transferTaxBps: null,
    failedStage: 0,
    statusBits: 0,
  };
}

// Common assets are explicitly treated as zero-tax and must not pull the Handler simulation runtime into the page.
const COMMON_PAIR_TAX_RESULT: HandlerTaxResult = {
  status: 'success',
  buyTaxBps: 0,
  sellTaxBps: 0,
  transferTaxBps: 0,
  failedStage: 0,
  statusBits: 7,
  freshness: 'fresh',
  readiness: 'trusted-exact',
};

function hasUnifiedDisplayTax(result: HandlerTaxResult): boolean {
  return result.status === 'success'
    && result.buyTaxBps !== null
    && Number.isSafeInteger(result.buyTaxBps)
    && result.buyTaxBps >= 0
    && result.buyTaxBps <= 10_000;
}

function asStaleUnifiedDisplayTax(result: HandlerTaxResult): HandlerTaxResult {
  return {
    ...result,
    freshness: 'stale',
    readiness: 'display-only',
    trustedBuyTaxBps: undefined,
  };
}

function clearHandlerTaxState(input: Pick<UseHandlerTaxEffectInput, 'handlerTaxRunKeyRef' | 'setHandlerTaxDetails' | 'setHandlerTaxLoading'>): void {
  input.handlerTaxRunKeyRef.current = '';
  input.setHandlerTaxLoading(false);
  input.setHandlerTaxDetails(null);
}

export interface UseHandlerTaxEffectInput {
  activeSwapMode: SwapMode;
  chainId: number;
  quoteSide: 'exactIn' | 'exactOut';
  currentQuoteKey: string;
  handlerTaxRunKeyRef: { current: string };
  hasActiveAmount: boolean;
  isPreviewFresh: boolean;
  quoteResult?: QuoteResult;
  selectionTaxRoutesByToken: Record<string, HandlerPreparedTaxRoutes>;
  selectionTaxRoutesKey: string;
  selectionTaxRoutesReadyKey: string;
  tokenIn?: Token;
  tokenOut?: Token;
  wallet?: WalletState;
  setHandlerTaxDetails: Dispatch<StateUpdater<HandlerTaxResult | null>>;
  setHandlerTaxLoading: Dispatch<StateUpdater<boolean>>;
}

export function useHandlerTaxEffect(input: UseHandlerTaxEffectInput): void {
  const modePathTax = useModePathTax(input);
  const [unifiedTaxRetryRevision, setUnifiedTaxRetryRevision] = useState(0);
  const latestInputRef = useRef(input);
  latestInputRef.current = input;
  const tokenInAddress = input.tokenIn?.address.toLowerCase() ?? '';
  const tokenOutAddress = input.tokenOut?.address.toLowerCase() ?? '';
  const walletAccount = input.wallet?.account?.toLowerCase() ?? '';
  const unifiedRawQuote = input.quoteResult?.raw;
  const unifiedRouteHash = isUnifiedV7RawQuote(unifiedRawQuote)
    ? unifiedRawQuote.executionPlan.mainRoute.routeHash.toLowerCase()
    : '';
  const unifiedAmountKey = isUnifiedV7RawQuote(unifiedRawQuote)
    ? ('amountIn' in unifiedRawQuote.request
        ? `in:${unifiedRawQuote.request.amountIn}`
        : `out:${unifiedRawQuote.request.amountOut}`)
    : '';
  // Unified 刷新会在写入下一份同币对报价前短暂清空 quoteResult。保留最近
  // routeHash，避免税率结果 -> quote 滑点 -> 清空报价 -> 清空税率的反馈环。
  // chain / 账户 / 币对变化时同步丢弃，绝不跨交易上下文复用。
  const unifiedTaxContextKey = [
    input.chainId,
    walletAccount,
    tokenInAddress,
    tokenOutAddress,
    input.quoteSide,
  ].join(':');
  const latestUnifiedTaxRouteRef = useRef({
    contextKey: unifiedTaxContextKey,
    routeHash: '',
    amountKey: '',
  });
  const latestSuccessfulUnifiedTaxRef = useRef<{
    contextKey: string;
    routeHash: string;
    result?: HandlerTaxResult;
  }>({ contextKey: unifiedTaxContextKey, routeHash: '' });
  if (latestUnifiedTaxRouteRef.current.contextKey !== unifiedTaxContextKey) {
    latestUnifiedTaxRouteRef.current = { contextKey: unifiedTaxContextKey, routeHash: '', amountKey: '' };
  }
  if (latestSuccessfulUnifiedTaxRef.current.contextKey !== unifiedTaxContextKey) {
    latestSuccessfulUnifiedTaxRef.current = { contextKey: unifiedTaxContextKey, routeHash: '' };
  }
  if (unifiedRouteHash) {
    latestUnifiedTaxRouteRef.current.routeHash = unifiedRouteHash;
    latestUnifiedTaxRouteRef.current.amountKey = unifiedAmountKey;
  }
  const stableUnifiedRouteHash = unifiedRouteHash || latestUnifiedTaxRouteRef.current.routeHash;
  const stableUnifiedAmountKey = unifiedAmountKey || latestUnifiedTaxRouteRef.current.amountKey;
  const routeFiQuoteIdentity = input.quoteResult?.sourceId === 'routefi'
    ? `${input.quoteResult.sourceId}:${input.quoteResult.requestKey}`
    : '';

  useEffect(() => {
    if (modePathTax) return;
    clearHandlerTaxState(latestInputRef.current);
  }, [input.chainId, tokenInAddress, tokenOutAddress, modePathTax]);

  useEffect(() => {
    if (modePathTax) return;
    const current = latestInputRef.current;
    const unifiedRuntime = isUnifiedSwapRuntime(current.chainId);
    const currentRawQuote = current.quoteResult?.raw;
    const unifiedV7 = isUnifiedV7RawQuote(currentRawQuote);
    const supportedSwapMode = isStandardOnchainSwapMode(current.activeSwapMode)
      || ((unifiedRuntime || unifiedV7) && isUnifiedOnchainSwapMode(current.activeSwapMode));
    if (!supportedSwapMode || !selectionPolicyForMode(current.activeSwapMode).handlerTax || !current.tokenIn || !current.tokenOut) {
      clearHandlerTaxState(current);
      return undefined;
    }

    if (isCommonTokenPair(current.tokenIn, current.tokenOut)) {
      current.handlerTaxRunKeyRef.current = [
        current.chainId,
        current.tokenIn.address.toLowerCase(),
        current.tokenOut.address.toLowerCase(),
        'common-zero-tax',
      ].join(':');
      current.setHandlerTaxLoading(false);
      current.setHandlerTaxDetails(COMMON_PAIR_TAX_RESULT);
      return undefined;
    }

    // 路径基础税属于交易详情证据，不是自动滑点专属能力；这里不得引入滑点偏好门禁。
    if (unifiedRuntime && !unifiedV7) {
      // 同一 Unified 上下文的周期刷新期间保留已完成或进行中的测税；新币对、
      // 账户或链会在上方 context key 改变时清空 stableUnifiedRouteHash。
      if (stableUnifiedRouteHash) {
        const retryTimeout = window.setTimeout(
          () => setUnifiedTaxRetryRevision((revision) => revision + 1),
          getSwapRefreshIntervalMs(current.chainId, 'handlerTaxRetry'),
        );
        return () => window.clearTimeout(retryTimeout);
      }
      current.handlerTaxRunKeyRef.current = '';
      current.setHandlerTaxLoading(current.hasActiveAmount);
      current.setHandlerTaxDetails(null);
      return undefined;
    }
    const taxRoutesReady = unifiedV7 || Boolean(
      current.selectionTaxRoutesKey && current.selectionTaxRoutesReadyKey === current.selectionTaxRoutesKey,
    );
    if (!current.selectionTaxRoutesKey && !unifiedV7) return undefined;
    if (!taxRoutesReady) {
      current.handlerTaxRunKeyRef.current = '';
      current.setHandlerTaxLoading(true);
      return undefined;
    }

    const currentUnifiedAmountKey = unifiedV7
      ? ('amountIn' in currentRawQuote.request
          ? `in:${currentRawQuote.request.amountIn}`
          : `out:${currentRawQuote.request.amountOut}`)
      : '';
    const taxRunScopeKey = [
      current.chainId,
      current.wallet?.account?.toLowerCase() ?? '',
      current.tokenIn.address.toLowerCase(),
      current.tokenOut.address.toLowerCase(),
      current.quoteSide,
      `routefi-init:${current.selectionTaxRoutesKey}`,
      unifiedV7 ? currentRawQuote.executionPlan.mainRoute.routeHash.toLowerCase() : '',
      currentUnifiedAmountKey,
    ].join(':');
    const taxRunKey = [
      taxRunScopeKey,
      unifiedV7 ? current.quoteResult?.requestKey ?? '' : '',
      unifiedV7 ? currentRawQuote.executionPlan.planHash.toLowerCase() : '',
    ].join(':');
    if (current.handlerTaxRunKeyRef.current === taxRunKey) return undefined;

    let cancelled = false;
    let completed = false;
    let successfulUnifiedTax = false;
    let retryTimeout: number | undefined;
    current.handlerTaxRunKeyRef.current = taxRunKey;
    current.setHandlerTaxLoading(true);

    const currentUnifiedRouteHash = unifiedV7
      ? currentRawQuote.executionPlan.mainRoute.routeHash.toLowerCase()
      : '';
    const previousUnifiedTax = latestSuccessfulUnifiedTaxRef.current;
    if (
      unifiedV7
      && previousUnifiedTax.contextKey === unifiedTaxContextKey
      && previousUnifiedTax.result
      && previousUnifiedTax.routeHash !== currentUnifiedRouteHash
    ) {
      // 路线变化后旧税率仅继续用于稳定 UI；自动滑点必须等待当前路线的新鲜证据。
      current.setHandlerTaxDetails(asStaleUnifiedDisplayTax(previousUnifiedTax.result));
    }

    const applyTaxDetails = (taxDetails: HandlerTaxResult) => {
      if (!unifiedV7) {
        current.setHandlerTaxDetails(taxDetails);
        return;
      }
      if (hasUnifiedDisplayTax(taxDetails)) {
        successfulUnifiedTax = true;
        if (retryTimeout !== undefined) window.clearTimeout(retryTimeout);
        latestSuccessfulUnifiedTaxRef.current = {
          contextKey: unifiedTaxContextKey,
          routeHash: currentUnifiedRouteHash,
          result: taxDetails,
        };
        current.setHandlerTaxDetails(taxDetails);
        return;
      }
      const lastSuccessful = latestSuccessfulUnifiedTaxRef.current;
      if (lastSuccessful.contextKey === unifiedTaxContextKey && lastSuccessful.result) {
        current.setHandlerTaxDetails(asStaleUnifiedDisplayTax(lastSuccessful.result));
        return;
      }
      current.setHandlerTaxDetails(taxDetails);
    };

    const runTax = () => {
      void loadHandlerTaxRuntime()
        .then((runtime) =>
          runtime.loadRouteFiPairHandlerTax({
            chainId: current.chainId,
            tokenIn: current.tokenIn as Token,
            tokenOut: current.tokenOut as Token,
            account: current.wallet?.account,
            selectionTaxRoutesKey: current.selectionTaxRoutesKey,
            selectionTaxRoutesReadyKey: current.selectionTaxRoutesReadyKey,
            preparedRoutesByToken: current.selectionTaxRoutesByToken,
            quoteResult: current.quoteResult,
            onRefresh: (taxDetails) => {
              if (!cancelled) applyTaxDetails(taxDetails);
            },
          }),
        )
        .then((taxDetails) => {
          if (cancelled) return;
          if (taxDetails) applyTaxDetails(taxDetails);
        })
        .catch(() => {
          if (cancelled) return;
          applyTaxDetails(failedHandlerTaxResult());
        })
        .finally(() => {
          completed = true;
          if (cancelled) return;
          current.setHandlerTaxLoading(false);
          if (unifiedV7 && !successfulUnifiedTax) {
            if (current.handlerTaxRunKeyRef.current === taxRunKey) {
              current.handlerTaxRunKeyRef.current = '';
            }
            retryTimeout = window.setTimeout(
              () => setUnifiedTaxRetryRevision((revision) => revision + 1),
              getSwapRefreshIntervalMs(current.chainId, 'handlerTaxRetry'),
            );
          }
        });
    };

    const timeout = window.setTimeout(runTax, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (retryTimeout !== undefined) window.clearTimeout(retryTimeout);
      if (!completed && current.handlerTaxRunKeyRef.current === taxRunKey) {
        current.handlerTaxRunKeyRef.current = '';
      }
    };
  }, [
    modePathTax,
    input.chainId,
    input.activeSwapMode,
    input.selectionTaxRoutesKey,
    input.selectionTaxRoutesReadyKey,
    input.quoteSide,
    stableUnifiedAmountKey,
    unifiedTaxRetryRevision,
    tokenInAddress,
    tokenOutAddress,
    stableUnifiedRouteHash,
    walletAccount,
  ]);

  useEffect(() => {
    if (modePathTax) return;
    // BSC Unified V7 只使用带 execution plan 的税率 Simulator；不能在报价
    // 刷新间隙退回旧 Handler 路线准备流程并清空当前税率。
    if (isUnifiedSwapRuntime(input.chainId)) return undefined;
    if (
      input.activeSwapMode !== 'routefi'
      || input.selectionTaxRoutesKey
      || !input.tokenIn
      || !input.tokenOut
      || isCommonTokenPair(input.tokenIn, input.tokenOut)
    ) {
      return undefined;
    }
    const routeFiQuoteReady =
      input.hasActiveAmount &&
      input.isPreviewFresh &&
      input.quoteResult?.sourceId === 'routefi' &&
      input.quoteResult.requestKey === input.currentQuoteKey;
    if (!routeFiQuoteReady) {
      clearHandlerTaxState(input);
      return undefined;
    }

    const taxRunKey = [
      input.chainId,
      input.wallet?.account?.toLowerCase() ?? '',
      input.tokenIn.address.toLowerCase(),
      input.tokenOut.address.toLowerCase(),
      `routefi-common:${input.currentQuoteKey}`,
    ].join(':');
    if (input.handlerTaxRunKeyRef.current === taxRunKey) return undefined;

    let cancelled = false;
    let completed = false;
    input.handlerTaxRunKeyRef.current = taxRunKey;
    input.setHandlerTaxLoading(true);

    const timeout = window.setTimeout(() => {
      void loadHandlerTaxRuntime()
        .then((runtime) =>
          runtime.loadRouteFiPairHandlerTax({
            chainId: input.chainId,
            tokenIn: input.tokenIn as Token,
            tokenOut: input.tokenOut as Token,
            account: input.wallet?.account,
            selectionTaxRoutesKey: input.selectionTaxRoutesKey,
            selectionTaxRoutesReadyKey: input.selectionTaxRoutesReadyKey,
            quoteResult: input.quoteResult,
            onRefresh: (taxDetails) => {
              if (!cancelled) input.setHandlerTaxDetails(taxDetails);
            },
          }),
        )
        .then((taxDetails) => {
          if (cancelled) return;
          if (taxDetails) input.setHandlerTaxDetails(taxDetails);
        })
        .catch(() => {
          if (cancelled) return;
          input.setHandlerTaxDetails(failedHandlerTaxResult());
        })
        .finally(() => {
          completed = true;
          if (!cancelled) input.setHandlerTaxLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (!completed && input.handlerTaxRunKeyRef.current === taxRunKey) {
        input.handlerTaxRunKeyRef.current = '';
      }
    };
  }, [
    modePathTax,
    input.activeSwapMode,
    input.chainId,
    input.currentQuoteKey,
    input.hasActiveAmount,
    input.isPreviewFresh,
    routeFiQuoteIdentity,
    input.selectionTaxRoutesKey,
    tokenInAddress,
    tokenOutAddress,
    walletAccount,
  ]);
}

export function HandlerTaxEffectHost(input: UseHandlerTaxEffectInput) {
  useHandlerTaxEffect(input);
  return null;
}
