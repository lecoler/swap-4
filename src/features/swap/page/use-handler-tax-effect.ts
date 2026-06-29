import { useEffect } from 'preact/hooks';
import type { Dispatch, StateUpdater } from 'preact/hooks';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/routefi/types';
import type { WalletState } from '../../../domains/wallet/wallet-types';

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

export interface UseHandlerTaxEffectInput {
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
    if (
      !input.hasActiveAmount ||
      !input.isPreviewFresh ||
      !input.quoteResult ||
      input.quoteResult.requestKey !== input.currentQuoteKey ||
      !input.tokenIn ||
      !input.tokenOut
    ) {
      input.handlerTaxRunKeyRef.current = '';
      input.setHandlerTaxLoading(false);
      input.setHandlerTaxDetails(null);
      return undefined;
    }
    if (input.quoteResult.sourceId !== 'routefi') {
      input.handlerTaxRunKeyRef.current = '';
      input.setHandlerTaxLoading(false);
      input.setHandlerTaxDetails(null);
      return undefined;
    }

    const taxExpectedOutReady = input.selectionTaxExpectedOutReadyKey === input.selectionTaxExpectedOutKey;
    const taxRunKey = [
      input.chainId,
      input.wallet?.account?.toLowerCase() ?? '',
      input.tokenIn.address.toLowerCase(),
      input.tokenOut.address.toLowerCase(),
      taxExpectedOutReady ? input.selectionTaxExpectedOutKey : 'pending-tax-expected-out',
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
            buyExpectedOutByToken: taxExpectedOutReady ? input.selectionTaxExpectedOutByToken : undefined,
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
    input.chainId,
    input.currentQuoteKey,
    input.hasActiveAmount,
    input.isPreviewFresh,
    input.quoteResult,
    input.selectionTaxExpectedOutByToken,
    input.selectionTaxExpectedOutKey,
    input.selectionTaxExpectedOutReadyKey,
    input.tokenIn,
    input.tokenOut,
    input.wallet?.account,
  ]);
}
