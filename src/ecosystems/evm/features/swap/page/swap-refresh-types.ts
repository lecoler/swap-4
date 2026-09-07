import type { Dispatch, StateUpdater } from 'preact/hooks';
import type { RefreshTaskHandle } from '../../../../../shared/scheduler/global-refresh-scheduler';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';
import type { QuoteRate } from '../../../domains/quotes/quote-estimate';
import { type QuoteRequestContext, type QuoteResult } from '../../../domains/quotes/quote-source';
import type {
  AccountAwareOutputRequest,
  AccountAwareOutputResolution,
  AccountAwareOutputState,
} from '../../../domains/routefi/onchain/account-aware-output';
import type { FinalQuote, PreviewQuote, Token } from '../../../domains/trading/types';
import type {
  UnifiedDynamicSlippageRequest,
  UnifiedDynamicSlippageResolution,
  UnifiedDynamicSlippageState,
} from '../../../domains/unified/versions/single-plan-v7/dynamic-slippage';
import { type SwapAllowanceContext } from '../../../domains/wallet/swap-allowance-snapshot';
import type { SwapApprovalMode } from '../../../domains/wallet/swap-approval-mode';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import type { SwapStatus } from '../tx/swap-status';
import { type SubmitAttemptState } from '../tx/swap-submit-attempt';
import type { InternalModeInitState, SwapAsyncContext } from './swap-page-types';
export interface SwapRefreshEffectInput {
  activePriceTokens: Token[];
  activeSwapMode: SwapMode;
  approvalMode: SwapApprovalMode;
  balanceDirtyKey: string;
  chainId: number;
  currentQuoteKey: string;
  estimatedQuoteActive: boolean;
  hasActiveAmount: boolean;
  internalModeInitKey: string;
  internalModeInitState?: InternalModeInitState;
  isPreviewFresh: boolean;
  knownPricePoolKinds?: Record<string, HandlerPoolKind>;
  pollingQuoteContext?: QuoteRequestContext;
  previewKey: string;
  quotePollingSubmitting: boolean;
  quoteRefreshRequestRevision: number;
  quoteResult?: QuoteResult;
  refreshDefaultGasPrice?: () => Promise<string | undefined>;
  allowanceReadinessKey: string;
  allowanceContext?: SwapAllowanceContext;
  allowanceRefreshIntervalMs: number;
  readinessPrecheckKey: string;
  onchainRecipient?: `0x${string}`;
  baseSlippageBps: number;
  accountAwareOutputRequest?: AccountAwareOutputRequest;
  accountAwareOutputResolution: AccountAwareOutputResolution;
  unifiedDynamicSlippageRequest?: UnifiedDynamicSlippageRequest;
  unifiedDynamicSlippageResolution: UnifiedDynamicSlippageResolution;
  status: SwapStatus;
  tokenIn?: Token;
  tokenOut?: Token;
  tokenPriceKey: string;
  wallet?: WalletState;
  balanceDirtyKeyRef: {
    current: string;
  };
  latestSwapAsyncContextRef: {
    current: SwapAsyncContext;
  };
  latestSwapStatusRef: {
    current: SwapStatus;
  };
  latestAccountAwareOutputIdentityRef: {
    current: string;
  };
  latestUnifiedDynamicSlippageIdentityRef: {
    current: string;
  };
  submitAttemptRef: {
    current: SubmitAttemptState;
  };
  pendingSwapRefreshRunKeyRef: {
    current: string;
  };
  readinessPrecheckKeyRef: {
    current: string;
  };
  swapRefreshHandleRef: {
    current: RefreshTaskHandle | null;
  };
  setCurrentQuoteKey: Dispatch<StateUpdater<string>>;
  clearTransientQuoteError: () => void;
  setTransientQuoteError: Dispatch<StateUpdater<string>>;
  setEstimatedQuoteActive: Dispatch<StateUpdater<boolean>>;
  setExecutablePreviewKey: Dispatch<StateUpdater<string>>;
  setFinalQuote: Dispatch<StateUpdater<FinalQuote | undefined>>;
  setInternalModeKind: Dispatch<StateUpdater<InternalPoolKind | undefined>>;
  clearInit: Dispatch<StateUpdater<InternalModeInitState | undefined>>;
  setLastInternalQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setPayAmount: Dispatch<StateUpdater<string>>;
  setPayBalance: (balance: string | undefined) => void;
  setPreview: Dispatch<StateUpdater<PreviewQuote | undefined>>;
  setPreviewKey: Dispatch<StateUpdater<string>>;
  setPriceRefreshKey: Dispatch<StateUpdater<number>>;
  setPrices: Dispatch<StateUpdater<Record<string, number>>>;
  setQuoteBlockingMessage: Dispatch<StateUpdater<string>>;
  setQuotePollingActive: Dispatch<StateUpdater<boolean>>;
  setQuoteRate: Dispatch<StateUpdater<QuoteRate | undefined>>;
  setQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
  setReadinessPrecheckReadyKey: Dispatch<StateUpdater<string>>;
  setReceiveAmount: Dispatch<StateUpdater<string>>;
  setReceiveBalance: (balance: string | undefined) => void;
  setStatus: Dispatch<StateUpdater<SwapStatus>>;
  setAccountAwareOutputState: Dispatch<StateUpdater<AccountAwareOutputState>>;
  setUnifiedDynamicSlippageState: Dispatch<StateUpdater<UnifiedDynamicSlippageState>>;
  reselect: () => void;
}
export interface SwapRefreshRuntimeControl {
  isStopped: () => boolean;
  quoteControllerRef: {
    current: AbortController | undefined;
  };
}
export interface QuoteRefreshCallbacks {
  applyQuoteRefreshResult: (result: QuoteResult, requestKey: string) => void;
  resetUnavailableQuote: (error: unknown, requestKey: string) => Promise<void>;
  isCurrentQuoteContext: (requestKey: string) => boolean;
}
