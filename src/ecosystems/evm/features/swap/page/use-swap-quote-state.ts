import { useTradeSimulationExpiry } from './use-trade-simulation';
import { useRef, useState } from 'preact/hooks';
import { type QuoteRate } from '../../../domains/quotes/quote-estimate';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type {
  AccountAwareOutputRequest,
  AccountAwareOutputResolution,
  AccountAwareOutputState,
} from '../../../domains/routefi/onchain/account-aware-output';
import type { FinalQuote, PreviewQuote } from '../../../domains/trading/types';
import type {
  UnifiedDynamicSlippageRequest,
  UnifiedDynamicSlippageResolution,
  UnifiedDynamicSlippageState,
} from '../../../domains/unified/versions/single-plan-v7/dynamic-slippage';
import type { SwapStatus } from '../tx/swap-status';

export interface AccountAwareOutputDerivedState {
  scopeKey: string;
  quote?: QuoteResult;
  request?: AccountAwareOutputRequest;
  resolution: AccountAwareOutputResolution;
  resolutionKey: string;
}

const INELIGIBLE_ACCOUNT_OUTPUT: AccountAwareOutputDerivedState = {
  scopeKey: '',
  resolution: { status: 'ineligible' },
  resolutionKey: 'ineligible',
};

export interface UnifiedDynamicSlippageDerivedState {
  scopeKey: string;
  quote?: QuoteResult;
  request?: UnifiedDynamicSlippageRequest;
  resolution: UnifiedDynamicSlippageResolution;
  resolutionKey: string;
}

const INELIGIBLE_UNIFIED_DYNAMIC_SLIPPAGE: UnifiedDynamicSlippageDerivedState = {
  scopeKey: '',
  resolution: { status: 'ineligible' },
  resolutionKey: 'ineligible',
};

export function useSwapQuoteState() {
  const [status, setStatus] = useState<SwapStatus>('idle');
  const [preview, setPreview] = useState<PreviewQuote>();
  const [quoteResult, setQuoteResult] = useState<QuoteResult>();
  const [lastInternalQuoteResult, setLastInternalQuoteResult] = useState<QuoteResult>();
  const [previewKey, setPreviewKey] = useState('');
  const [executablePreviewKey, setExecutablePreviewKey] = useState('');
  const [currentQuoteKey, setCurrentQuoteKey] = useState('');
  const [quoteRate, setQuoteRate] = useState<QuoteRate>();
  const quoteRateRef = useRef(quoteRate);
  quoteRateRef.current = quoteRate;
  const [estimatedQuoteActive, setEstimatedQuoteActive] = useState(false);
  const [quotePollingActive, setQuotePollingActive] = useState(false);
  const [, setQuoteFreshnessRevision] = useState(0);
  const [finalQuote, setFinalQuote] = useState<FinalQuote>();
  const [accountAwareOutputState, setAccountAwareOutputState] = useState<AccountAwareOutputState>({ status: 'idle' });
  const [accountAwareOutputDerived, setAccountAwareOutputDerived] = useState(INELIGIBLE_ACCOUNT_OUTPUT);
  const accountAwareOutputFreshnessRevision = useTradeSimulationExpiry(accountAwareOutputState);
  const [unifiedDynamicSlippageState, setUnifiedDynamicSlippageState] = useState<UnifiedDynamicSlippageState>({ status: 'idle' });
  const [unifiedDynamicSlippageDerived, setUnifiedDynamicSlippageDerived] = useState(INELIGIBLE_UNIFIED_DYNAMIC_SLIPPAGE);
  return {
    status,
    setStatus,
    preview,
    setPreview,
    quoteResult,
    setQuoteResult,
    lastInternalQuoteResult,
    setLastInternalQuoteResult,
    previewKey,
    setPreviewKey,
    executablePreviewKey,
    setExecutablePreviewKey,
    currentQuoteKey,
    setCurrentQuoteKey,
    quoteRate,
    setQuoteRate,
    quoteRateRef,
    estimatedQuoteActive,
    setEstimatedQuoteActive,
    quotePollingActive,
    setQuotePollingActive,
    setQuoteFreshnessRevision,
    finalQuote,
    setFinalQuote,
    accountAwareOutputState,
    setAccountAwareOutputState,
    accountAwareOutputDerived,
    setAccountAwareOutputDerived,
    accountAwareOutputFreshnessRevision,
    unifiedDynamicSlippageState,
    setUnifiedDynamicSlippageState,
    unifiedDynamicSlippageDerived,
    setUnifiedDynamicSlippageDerived,
  };
}
