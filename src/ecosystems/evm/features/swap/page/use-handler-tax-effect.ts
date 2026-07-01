import { useEffect } from 'preact/hooks';
import type { Dispatch, StateUpdater } from 'preact/hooks';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/routefi/types';
import type { WalletState } from '../../../domains/wallet/wallet-types';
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
  selectionTaxExpectedOutByToken: Record<string, bigint>;
  selectionTaxExpectedOutKey: string;
  selectionTaxExpectedOutReadyKey: string;
  tokenIn?: Token;
  tokenOut?: Token;
  wallet?: WalletState;
  setHandlerTaxDetails: Dispatch<StateUpdater<HandlerTaxResult | null>>;
  setHandlerTaxLoading: Dispatch<StateUpdater<boolean>>;
}

export function useHandlerTaxEffect(input: UseHandlerTaxEffectInput): void {
  useEffect(() => {
    if (input.activeSwapMode !== 'routefi' || !input.tokenIn || !input.tokenOut) {
      clearHandlerTaxState(input);
      return undefined;
    }

    const taxExpectedOutReady = Boolean(
      input.selectionTaxExpectedOutKey && input.selectionTaxExpectedOutReadyKey === input.selectionTaxExpectedOutKey,
    );
    if (!input.selectionTaxExpectedOutKey) return undefined;
    if (!taxExpectedOutReady) {
      clearHandlerTaxState(input);
      return undefined;
    }

    const taxRunKey = [
      input.chainId,
      input.wallet?.account?.toLowerCase() ?? '',
      input.tokenIn.address.toLowerCase(),
      input.tokenOut.address.toLowerCase(),
      `routefi-init:${input.selectionTaxExpectedOutKey}`,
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
            selectionTaxExpectedOutKey: input.selectionTaxExpectedOutKey,
            selectionTaxExpectedOutReadyKey: input.selectionTaxExpectedOutReadyKey,
            buyExpectedOutByToken: input.selectionTaxExpectedOutByToken,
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
    input.selectionTaxExpectedOutByToken,
    input.selectionTaxExpectedOutKey,
    input.selectionTaxExpectedOutReadyKey,
    input.tokenIn,
    input.tokenOut,
    input.wallet?.account,
  ]);

  useEffect(() => {
    if (input.activeSwapMode !== 'routefi' || input.selectionTaxExpectedOutKey || !input.tokenIn || !input.tokenOut) {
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
            selectionTaxExpectedOutKey: input.selectionTaxExpectedOutKey,
            selectionTaxExpectedOutReadyKey: input.selectionTaxExpectedOutReadyKey,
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
    input.selectionTaxExpectedOutKey,
    input.tokenIn,
    input.tokenOut,
    input.wallet?.account,
  ]);
}
