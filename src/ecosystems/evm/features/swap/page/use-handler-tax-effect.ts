import { useEffect } from 'preact/hooks';
import type { Dispatch, StateUpdater } from 'preact/hooks';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/routefi/types';
import type { HandlerPreparedTaxRoutes } from '../../../domains/handler/handler-types';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { isCommonTokenPair } from '../../../domains/tokens/common-tokens';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';

let handlerTaxRuntimePromise: Promise<typeof import('./handler-tax-runtime')> | undefined;

function loadHandlerTaxRuntime() {
  handlerTaxRuntimePromise ??= import('./handler-tax-runtime').catch((error) => {
    handlerTaxRuntimePromise = undefined;
    throw error;
  });
  return handlerTaxRuntimePromise;
}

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

function clearHandlerTaxState(input: Pick<UseHandlerTaxEffectInput, 'handlerTaxRunKeyRef' | 'setHandlerTaxDetails' | 'setHandlerTaxLoading'>): void {
  input.handlerTaxRunKeyRef.current = '';
  input.setHandlerTaxLoading(false);
  input.setHandlerTaxDetails(null);
}

export interface UseHandlerTaxEffectInput {
  activeSwapMode: SwapMode;
  chainId: number;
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
  useEffect(() => {
    clearHandlerTaxState(input);
  }, [input.chainId, input.tokenIn?.address, input.tokenOut?.address]);

  useEffect(() => {
    if (input.activeSwapMode !== 'routefi' || !input.tokenIn || !input.tokenOut) {
      clearHandlerTaxState(input);
      return undefined;
    }

    if (isCommonTokenPair(input.tokenIn, input.tokenOut)) {
      input.handlerTaxRunKeyRef.current = [
        input.chainId,
        input.tokenIn.address.toLowerCase(),
        input.tokenOut.address.toLowerCase(),
        'common-zero-tax',
      ].join(':');
      input.setHandlerTaxLoading(false);
      input.setHandlerTaxDetails(COMMON_PAIR_TAX_RESULT);
      return undefined;
    }

    const unifiedRuntime = isUnifiedSwapRuntime(input.chainId);
    const unifiedRawQuote = input.quoteResult?.raw;
    const unifiedV7 = isUnifiedV7RawQuote(unifiedRawQuote);
    if (unifiedRuntime && !unifiedV7) {
      input.handlerTaxRunKeyRef.current = '';
      input.setHandlerTaxLoading(input.hasActiveAmount);
      input.setHandlerTaxDetails(null);
      return undefined;
    }
    const taxRoutesReady = unifiedV7 || Boolean(
      input.selectionTaxRoutesKey && input.selectionTaxRoutesReadyKey === input.selectionTaxRoutesKey,
    );
    if (!input.selectionTaxRoutesKey && !unifiedV7) return undefined;
    if (!taxRoutesReady) {
      input.handlerTaxRunKeyRef.current = '';
      input.setHandlerTaxLoading(true);
      return undefined;
    }

    const taxRunKey = [
      input.chainId,
      input.wallet?.account?.toLowerCase() ?? '',
      input.tokenIn.address.toLowerCase(),
      input.tokenOut.address.toLowerCase(),
      `routefi-init:${input.selectionTaxRoutesKey}`,
      unifiedV7 ? unifiedRawQuote.executionPlan.mainRoute.routeHash.toLowerCase() : '',
    ].join(':');
    if (input.handlerTaxRunKeyRef.current === taxRunKey) return undefined;

    let cancelled = false;
    let completed = false;
    input.handlerTaxRunKeyRef.current = taxRunKey;
    input.setHandlerTaxLoading(true);

    const runTax = () => {
      void loadHandlerTaxRuntime()
        .then((runtime) =>
          runtime.loadRouteFiPairHandlerTax({
            chainId: input.chainId,
            tokenIn: input.tokenIn as Token,
            tokenOut: input.tokenOut as Token,
            account: input.wallet?.account,
            selectionTaxRoutesKey: input.selectionTaxRoutesKey,
            selectionTaxRoutesReadyKey: input.selectionTaxRoutesReadyKey,
            preparedRoutesByToken: input.selectionTaxRoutesByToken,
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
    };

    const timeout = window.setTimeout(runTax, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (!completed && input.handlerTaxRunKeyRef.current === taxRunKey) {
        input.handlerTaxRunKeyRef.current = '';
      }
    };
  }, [
    input.chainId,
    input.activeSwapMode,
    input.selectionTaxRoutesByToken,
    input.selectionTaxRoutesKey,
    input.selectionTaxRoutesReadyKey,
    input.quoteResult,
    input.tokenIn,
    input.tokenOut,
    input.wallet?.account,
  ]);

  useEffect(() => {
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
    input.activeSwapMode,
    input.chainId,
    input.currentQuoteKey,
    input.hasActiveAmount,
    input.isPreviewFresh,
    input.quoteResult,
    input.selectionTaxRoutesKey,
    input.tokenIn,
    input.tokenOut,
    input.wallet?.account,
  ]);
}

export function HandlerTaxEffectHost(input: UseHandlerTaxEffectInput) {
  useHandlerTaxEffect(input);
  return null;
}
