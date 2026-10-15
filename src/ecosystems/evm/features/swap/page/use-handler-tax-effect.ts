import { useEffect, type Dispatch, type StateUpdater } from 'preact/hooks';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax-rules';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { SwapMode } from '../orchestration/local-selection';
import { useModePathTax } from './use-mode-path-tax';

export interface UseHandlerTaxEffectInput {
  activeSwapMode: SwapMode;
  chainId: number;
  quoteSide: 'exactIn' | 'exactOut';
  currentQuoteKey: string;
  hasActiveAmount: boolean;
  isPreviewFresh: boolean;
  quoteResult?: QuoteResult;
  tokenIn?: Token;
  tokenOut?: Token;
  wallet?: WalletState;
  setHandlerTaxDetails: Dispatch<StateUpdater<HandlerTaxResult | null>>;
  setHandlerTaxLoading: Dispatch<StateUpdater<boolean>>;
}

export function useHandlerTaxEffect(input: UseHandlerTaxEffectInput): void {
  const managed = useModePathTax(input);
  useEffect(() => {
    if (managed) return;
    input.setHandlerTaxDetails(null);
    input.setHandlerTaxLoading(false);
  }, [managed, input.activeSwapMode, input.chainId, input.quoteSide,
    input.wallet?.account, input.tokenIn?.address, input.tokenOut?.address]);
}

export function HandlerTaxEffectHost(input: UseHandlerTaxEffectInput) {
  useHandlerTaxEffect(input);
  return null;
}
