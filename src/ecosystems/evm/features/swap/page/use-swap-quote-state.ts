import { useMemo, useReducer, useRef, useState } from 'preact/hooks';
import type { QuoteRate } from '../../../domains/quotes/quote-estimate';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { FinalQuote, PreviewQuote } from '../../../domains/trading/types';
import type { SwapStatus } from '../tx/swap-status';

export interface SwapQuoteState {
  preview?: PreviewQuote;
  quoteResult?: QuoteResult;
  lastInternalQuoteResult?: QuoteResult;
  previewKey: string;
  executablePreviewKey: string;
  currentQuoteKey: string;
  quoteRate?: QuoteRate;
  estimatedQuoteActive: boolean;
  quotePollingActive: boolean;
  finalQuote?: FinalQuote;
}

const EMPTY_QUOTE: SwapQuoteState = {
  previewKey: '', executablePreviewKey: '', currentQuoteKey: '', estimatedQuoteActive: false, quotePollingActive: false,
};

type QuoteAction =
  | { type: 'clear'; keepRate: boolean; keepInternal: boolean; }
  | { type: 'input-changed'; }
  | { type: 'request'; key: string; preview?: PreviewQuote; }
  | { type: 'confirmed'; result: QuoteResult; }
  | { type: 'invalidate-execution'; }
  | { type: 'final'; quote?: FinalQuote; }
  | { type: 'rate'; rate?: QuoteRate; }
  | { type: 'estimate'; active: boolean; }
  | { type: 'refresh'; active: boolean; }
  | { type: 'clear-internal'; };

export function reduceSwapQuote(state: SwapQuoteState, action: QuoteAction): SwapQuoteState {
  switch (action.type) {
    case 'clear': return {
      ...EMPTY_QUOTE,
      quoteRate: action.keepRate ? state.quoteRate : undefined,
      lastInternalQuoteResult: action.keepInternal ? state.lastInternalQuoteResult : undefined,
    };
    case 'input-changed': return { ...state, finalQuote: undefined, executablePreviewKey: '', quoteResult: undefined };
    case 'request': return {
      ...state,
      currentQuoteKey: action.key,
      ...(state.currentQuoteKey !== action.key ? { finalQuote: undefined, executablePreviewKey: '', quoteResult: undefined } : {}),
      ...(action.preview ? { preview: action.preview, previewKey: action.key } : {}),
    };
    case 'confirmed': {
      const { result } = action;
      if (!result.preview || result.requestKey !== state.currentQuoteKey) return state;
      return {
        ...state,
        preview: result.preview,
        quoteResult: result,
        lastInternalQuoteResult: result.internalDetails ? result : undefined,
        currentQuoteKey: result.requestKey,
        previewKey: result.requestKey,
        executablePreviewKey: result.requestKey,
        estimatedQuoteActive: false,
        quotePollingActive: false,
      };
    }
    case 'invalidate-execution': return { ...state, finalQuote: undefined, executablePreviewKey: '' };
    case 'final': return { ...state, finalQuote: action.quote };
    case 'rate': return { ...state, quoteRate: action.rate };
    case 'estimate': return { ...state, estimatedQuoteActive: action.active };
    case 'refresh': return { ...state, quotePollingActive: action.active };
    case 'clear-internal': return { ...state, lastInternalQuoteResult: undefined };
  }
}

export interface SwapQuoteActions {
  clear(reason: 'pair' | 'amount' | 'unavailable' | 'submitted'): void;
  inputChanged(): void;
  request(key: string, cachedPreview?: PreviewQuote): void;
  confirm(result: QuoteResult): void;
  invalidateExecution(): void;
  prepareExecution(quote: FinalQuote | undefined): void;
  rememberRate(rate: QuoteRate | undefined): void;
  showEstimate(active: boolean): void;
  refreshing(active: boolean): void;
  clearInternalDetails(): void;
}

/** Only this owner changes quote snapshots and the keys that make them executable. */
export function useSwapQuoteState() {
  const [state, dispatch] = useReducer(reduceSwapQuote, EMPTY_QUOTE);
  const [status, setStatus] = useState<SwapStatus>('idle');
  const [,setQuoteFreshnessRevision] = useState(0);
  const quoteRateRef = useRef(state.quoteRate);
  quoteRateRef.current = state.quoteRate;
  const actions = useMemo<SwapQuoteActions>(() => ({
    clear: (reason) => dispatch({ type: 'clear', keepRate: reason === 'amount', keepInternal: reason === 'amount' }),
    inputChanged: () => dispatch({ type: 'input-changed' }),
    request: (key, preview) => dispatch({ type: 'request', key, preview }),
    confirm: (result) => dispatch({ type: 'confirmed', result }),
    invalidateExecution: () => dispatch({ type: 'invalidate-execution' }),
    prepareExecution: (quote) => dispatch({ type: 'final', quote }),
    rememberRate: (rate) => dispatch({ type: 'rate', rate }),
    showEstimate: (active) => dispatch({ type: 'estimate', active }),
    refreshing: (active) => dispatch({ type: 'refresh', active }),
    clearInternalDetails: () => dispatch({ type: 'clear-internal' }),
  }), []);
  return { ...state, status, setStatus, setQuoteFreshnessRevision, quoteRateRef, actions };
}
