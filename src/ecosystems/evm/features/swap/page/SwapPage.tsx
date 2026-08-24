import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type StateUpdater,
} from 'preact/hooks';
import { getChain, getChainRefreshIntervalMs, ZERO_ADDRESS } from '../../../config/chains';
import { getLoadedEvmCoreProfile } from '../../../config/chain-feature-profiles';
import { calculateUsdValuation, type ValuationResult } from '../../../domains/market/usd-valuation';
import { isHighPriceImpact } from '../../../domains/market/price-impact';
import type { GoPlusClient } from '../../../domains/risk/goplus';
import type { HoneypotClient } from '../../../domains/risk/honeypot';
import { resolveThirdPartyPairTaxBps } from '../../../domains/risk/risk-tax';
import { t } from '../../../../../shared/i18n';
import type { Address, FinalQuote, PreviewQuote, Token } from '../../../domains/routefi/types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import {
  type InternalPoolKind,
  type InternalPoolMatch,
} from '../../../domains/quotes/internal/internal-pool-types';
import { decimalToUnits, limitDecimalPlaces, percentDecimalAmount, unitsToDecimal } from '../../../../../shared/amount';
import { buildQuoteCacheKey, getCachedPreview, getCachedPreviewExpiresAt } from '../quote/quote-cache';
import { deriveQuoteDisplayState, selectDisplayQuoteResult } from '../quote/quote-display';
import {
  estimateAmountIn,
  estimateAmountOut,
  isQuoteRateUsable,
  type QuoteRate,
} from '../quote/quote-estimate';
import { resolveQuoteRequestDelay, type QuoteInputBurstState } from '../quote/quote-request-policy';
import { buildPreviewRequest } from '../quote/quote-mapping';
import {
  quoteSideFromEditedSide,
  isStandardOnchainSwapEnabled,
  resolveOnchainQuoteFeeModePolicy,
  type EditedSide,
} from '../core/quote-mode';
import {
  hasUnresolvedStoredTokenSelection,
  resolveStoredTokenSelection,
  storeTokenSelection,
} from '../core/token-selection';
import { clampSlippageBps, getStoredSlippageBps, storeSlippageBps } from '../../../../../shared/settings/slippage';
import type { SwapStatus } from '../tx/swap-status';
import { hasInsufficientSwapBalance, type SwapCtaWarningReason } from '../tx/swap-action-model';
import { deriveQuoteActionSnapshot } from '../tx/swap-quote-action-snapshot';
import {
  clearCustomTokens,
  getCustomTokens,
  removeCustomToken,
  saveCustomToken,
} from '../../../domains/tokens/custom-tokens';
import { buildTokenRegistry } from '../../../domains/tokens/token-registry';
import { getNativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { useGasSpeedSettings } from '../../../domains/wallet/use-gas-speed-settings';
import { useBatchSettings } from '../../../domains/wallet/use-batch-settings';
import { useWalletWatchAsset } from '../../../domains/wallet/use-wallet-watch-asset';
import {
  readSwapApprovalMode,
  writeSwapApprovalMode,
  type SwapApprovalMode,
} from '../../../domains/wallet/swap-approval-mode';
import type { SwapAllowanceSnapshot } from '../../../domains/wallet/swap-allowance-model';
import type {
  AccountAwareOutputRequest,
  AccountAwareOutputResolution,
  AccountAwareOutputState,
} from '../../../domains/routefi/onchain/account-aware-output';
import type { DynamicSlippageResolutionView } from '../../../domains/quotes/dynamic-slippage';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import type {
  UnifiedDynamicSlippageRequest,
  UnifiedDynamicSlippageResolution,
  UnifiedDynamicSlippageState,
} from '../../../domains/unified/versions/single-plan-v7/dynamic-slippage';
import { SwapBannerPlaceholder } from '../../../../../shared/components/swap/SwapBannerPlaceholder';
import { TokenDialogShell } from '../../../../../shared/components/swap/TokenDialogShell';
import type { ActiveStaticBanner, ActiveStaticTokenRankingItem } from '../../../../../shared/static-data';
import { readTokenRankingVisibility, writeTokenRankingVisibility } from '../../../../../shared/token-ranking/visibility';
import { SwapPanel } from '../components/SwapPanel';
import { useLazyComponent } from '../../../../../shared/hooks/useLazyComponent';
import { useFirstScreenIdleReady } from '../../../../../shared/hooks/use-first-screen-idle-ready';
import { buildTokenPricePollingCacheKey } from '../../../hooks/useTokenPricePolling';
import type {
  HandlerPoolKind,
  HandlerPreparedTaxRoutes,
  HandlerTaxReverseRouteCache,
} from '../../../domains/handler/handler-types';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import {
  requestDelayedRefreshIdleCallback,
  type RefreshTaskHandle,
} from '../../../../../shared/scheduler/global-refresh-scheduler';
import { ANNOUNCEMENT_IDLE_MIN_DELAY_MS } from '../../../../../shared/scheduler/idle-timing';
import { getCachedPrices } from '../../../domains/market/price-cache';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { buildSwapAsyncContext } from './swap-async-context';
import { sameTokenAddress } from './swap-address-helpers';
import {
  buildInternalModeInitKey,
  isInternalReceiveInputReadonly,
  isInternalSwapMode,
} from './swap-internal-mode-state';
import { nativeWrapSubmitText } from './swap-native-wrap-helpers';
import {
  resolveSwapAllowanceContext,
  resolveSwapAllowanceReadinessKey,
} from './swap-allowance-readiness';
import { resolveSwapSubmitCapabilityReady } from './swap-submit-capability';
import {
  getOnchainRouteFromQuoteResult,
  shouldPauseQuotePolling,
  toSourceQuoteSide,
} from './swap-quote-status-helpers';
import {
  buildKnownHandlerPoolKinds,
  isPricePoolKindsReadyForSwap,
  uniqueHandlerTaxTokens,
  uniqueNonCommonHandlerTokens,
} from './swap-tax-token-helpers';
import {
  hasPositiveDisplayAmount,
  previewInput,
  previewOutput,
  routeFiDisplayAmount,
  safeDecimalToUnits,
} from './swap-display-helpers';
import {
  fallbackTokens,
  initialTokenList,
  refreshTokenFromList,
} from './swap-selection-helpers';
import { useTokenRisk } from './use-token-risk';
import { usePostTxRefresh } from './use-post-tx-refresh';
import {
  preloadSelectionOrchestratorRuntime,
  useSelectionOrchestratorEffect,
} from './use-selection-orchestrator-effect';
import {
  preloadSwapRefreshRuntime,
  useSwapRefreshEffect,
} from './use-swap-refresh-effect';
import { useSwapSubmit } from './use-swap-submit';
import { useSwapSubmitAttempt } from './use-swap-submit-attempt';
import { useSwapApprovalUiState } from './use-swap-approval-ui-state';
import { isSubmitAttemptLoading } from '../tx/swap-submit-attempt';
import {
  AUTO_SLIPPAGE_EXTRA_BPS,
  getStoredAutoSlippageEnabled,
  formatSlippagePercentFromBps,
  resolveAutoSlippageState,
  resolveEffectiveSlippage,
  SWAP_WARNING_SLIPPAGE_BPS,
  storeAutoSlippageEnabled,
} from './auto-slippage';
import type {
  InternalModeInitState,
  InternalSettlementPreferenceState,
  SwapAsyncContext,
  SwapPageProps,
} from './swap-page-types';
let tokenSelectorPromise: Promise<typeof import('../../../components/TokenSelectorWithBalances')> | undefined;

function standardSwapModeForChain(chainId: number): 'unified' | 'routefi' {
  return isUnifiedSwapRuntime(chainId) ? 'unified' : 'routefi';
}

function isStandardOnchainSwapMode(mode: SwapMode): boolean {
  return mode === 'unified' || mode === 'routefi';
}

let internalTokenSelectionResolver:
  | typeof import('./internal-token-selection-policy')['resolveInternalTokenSelectionAction']
  | undefined;
const loadTokenSelector = () => {
  tokenSelectorPromise ??= Promise.all([
    import('../../../components/TokenSelectorWithBalances'),
    import('./internal-token-selection-policy'),
  ]).then(([module, selectionPolicy]) => {
    internalTokenSelectionResolver = selectionPolicy.resolveInternalTokenSelectionAction;
    return module;
  }).catch((error) => {
      tokenSelectorPromise = undefined;
      internalTokenSelectionResolver = undefined;
      throw error;
    });
  return tokenSelectorPromise.then((module) => module.TokenSelectorWithBalances);
};
const loadManageTokensDialog = () => import('../../../components/ManageTokensDialog').then((module) => module.ManageTokensDialog);
const loadSwapSettingsDialog = () => import('../../../components/SwapSettingsDialog').then((module) => module.SwapSettingsDialog);
const loadApprovalManagementDialog = () => import('../approval-management/ApprovalManagementDialog')
  .then((module) => module.ApprovalManagementDialog);
const loadSwapChartDialog = () => import('../../../components/SwapChartDialog').then((module) => module.SwapChartDialog);
const loadTokenRiskDialog = () => import('../../../components/TokenRiskDialog').then((module) => module.TokenRiskDialog);
const loadOnchainAdvancedRouteDialog = () =>
  import('../../../components/OnchainAdvancedRouteDialog').then((module) => module.OnchainAdvancedRouteDialog);
const loadQuoteDetails = () => import('../../../components/QuoteDetails').then((module) => module.QuoteDetails);
const loadRecipientField = () => import('../recipient/recipient-feature').then((module) => module.RecipientField);
const loadAllowancePreloadRuntime = () => import('./allowance-preload-runtime');
const loadInternalModeInitEffectHost = () =>
  import('./InternalModeInitEffectHost').then((module) => module.InternalModeInitEffectHost);
const loadRouteFiRouteDiscoveryEffectHost = () =>
  import('./use-routefi-route-discovery-effect').then((module) => module.RouteFiRouteDiscoveryEffectHost);
const preloadRouteFiRouteDiscovery = () =>
  import('./use-routefi-route-discovery-effect').then((module) => module.preloadRouteFiRouteDiscoveryRuntime());
type BannerFeature = typeof import('../../../../../shared/components/swap/banner-feature');
type TokenRankingFeature = typeof import('../../../../../shared/token-ranking/token-ranking-feature');
let bannerFeaturePromise: Promise<BannerFeature> | undefined;
let tokenRankingFeaturePromise: Promise<TokenRankingFeature> | undefined;

function loadBannerFeature(): Promise<BannerFeature> {
  bannerFeaturePromise ??= import('../../../../../shared/components/swap/banner-feature').catch((error) => {
    bannerFeaturePromise = undefined;
    throw error;
  });
  return bannerFeaturePromise;
}

function loadTokenRankingFeature(): Promise<TokenRankingFeature> {
  tokenRankingFeaturePromise ??= import('../../../../../shared/token-ranking/token-ranking-feature').catch((error) => {
    tokenRankingFeaturePromise = undefined;
    throw error;
  });
  return tokenRankingFeaturePromise;
}

const loadSwapBanner = () => loadBannerFeature().then((module) => module.SwapBanner);
const loadTokenRankingPanel = () => loadTokenRankingFeature().then((module) => module.TokenRankingPanel);
let swapTokenListRuntimePromise: Promise<typeof import('./swap-token-list-runtime')> | undefined;
let tokenSelectorRuntimePreloadPromise: Promise<void> | undefined;
let tokenBalancePrefetchRuntimePromise:
  Promise<typeof import('../../../domains/wallet/token-list-balance-prefetch-runtime')> | undefined;
const QUOTE_CRITICAL_WINDOW_TIMEOUT_MS = 12_000;

type TokenDialogState =
  | { mode: 'select'; side: EditedSide }
  | { mode: 'manage'; returnSide: EditedSide };

function balanceTokenKey(token: Token): string {
  return `${token.chainId}:${token.address.toLowerCase()}`;
}

function loadSwapTokenListRuntime() {
  swapTokenListRuntimePromise ??= import('./swap-token-list-runtime').catch((error) => {
    swapTokenListRuntimePromise = undefined;
    throw error;
  });
  return swapTokenListRuntimePromise;
}

function loadTokenBalancePrefetchRuntime() {
  tokenBalancePrefetchRuntimePromise ??= import('../../../domains/wallet/token-list-balance-prefetch-runtime').catch((error) => {
    tokenBalancePrefetchRuntimePromise = undefined;
    throw error;
  });
  return tokenBalancePrefetchRuntimePromise;
}

const loadSwapAllowanceLifecycleHost = () =>
  import('./SwapAllowanceLifecycleHost').then((module) => module.SwapAllowanceLifecycleHost);
const loadUnifiedDynamicSlippageHost = () =>
  import('./UnifiedDynamicSlippageHost').then((module) => module.UnifiedDynamicSlippageHost);
const loadOnchainSubmitTrackingEffectHost = () =>
  import('./use-onchain-submit-tracking').then((module) => module.OnchainSubmitTrackingEffectHost);
const loadHandlerTaxEffectHost = () =>
  import('./use-handler-tax-effect').then((module) => module.HandlerTaxEffectHost);

interface AccountAwareOutputDerivedState {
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

interface UnifiedDynamicSlippageDerivedState {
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

function hasDynamicSlippageCache(resolution: DynamicSlippageResolutionView): boolean {
  return resolution.status === 'ready'
    || (resolution.status === 'pending' || resolution.status === 'unavailable')
      && Boolean(resolution.lastKnownGood);
}

export function SwapPage(props: SwapPageProps) {
  const { chainId, wallet } = props;
  const unifiedRuntime = isUnifiedSwapRuntime(chainId);
  const walletWatchAsset = useWalletWatchAsset({ chainId, wallet });
  const coreCapabilities = getLoadedEvmCoreProfile(chainId)?.capabilities;
  const riskDetectionEnabled = coreCapabilities?.riskDetection !== false;
  const klineEnabled = coreCapabilities?.kline !== false;
  const [activeBanners, setActiveBanners] = useState<ActiveStaticBanner[]>();
  const [bannerLoading, setBannerLoading] = useState(true);
  const [bannerError, setBannerError] = useState('');
  const [bannerRetry, setBannerRetry] = useState(0);
  const activeBannersRef = useRef<ActiveStaticBanner[]>();
  const bannerAutoLoadedRef = useRef(false);
  const handledBannerRetryRef = useRef(0);
  const [rankingItems, setRankingItems] = useState<ActiveStaticTokenRankingItem[]>([]);
  const [rankingLoading, setRankingLoading] = useState(true);
  const [rankingError, setRankingError] = useState('');
  const [rankingRetry, setRankingRetry] = useState(0);
  const handledRankingRetryRef = useRef(0);
  const [rankingVisible, setRankingVisible] = useState(() => readTokenRankingVisibility());
  const swapAnchorRef = useRef<HTMLDivElement>(null);
  const [tokens, setTokens] = useState<Token[]>(() => initialTokenList(chainId));
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const [tokenIn, setTokenIn] = useState<Token | undefined>(tokens[0]);
  const [tokenOut, setTokenOut] = useState<Token | undefined>(tokens[1]);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [editedSide, setEditedSide] = useState<EditedSide>('pay');
  const [manualSlippageBps, setManualSlippageBps] = useState(() => getStoredSlippageBps());
  const [autoSlippageEnabled, setAutoSlippageEnabled] = useState(() => getStoredAutoSlippageEnabled());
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
  const [accountAwareOutputFreshnessRevision, setAccountAwareOutputFreshnessRevision] = useState(0);
  const [unifiedDynamicSlippageState, setUnifiedDynamicSlippageState] = useState<UnifiedDynamicSlippageState>({ status: 'idle' });
  const [unifiedDynamicSlippageDerived, setUnifiedDynamicSlippageDerived] = useState(INELIGIBLE_UNIFIED_DYNAMIC_SLIPPAGE);
  const [selectionPoolKinds, setSelectionPoolKinds] = useState<Record<string, HandlerPoolKind>>({});
  const [selectionPoolKindReadyKey, setSelectionPoolKindReadyKey] = useState('');
  const [v2SelectionRevision, setV2Revision] = useState(0);
  const [selectionTaxRoutesByToken, setSelectionTaxRoutesByToken] = useState<Record<string, HandlerPreparedTaxRoutes>>({});
  const [selectionTaxRoutesReadyKey, setSelectionTaxRoutesReadyKey] = useState('');
  const selectionTaxReverseRouteCacheRef = useRef<HandlerTaxReverseRouteCache>(new Map());
  const [activeSwapMode, setActiveSwapMode] = useState<SwapMode>(() => standardSwapModeForChain(chainId));
  const quoteCriticalAmount = editedSide === 'pay' ? payAmount : receiveAmount;
  const quoteContextCurrent = Boolean(
    currentQuoteKey
    && (
      quoteResult?.requestKey === currentQuoteKey
      || executablePreviewKey === currentQuoteKey
    ),
  );
  const quoteTerminalFailure = status === 'quoteUnavailable'
    || status === 'tradingUnavailable'
    || status === 'rateLimited'
    || status === 'error';
  const quoteCriticalWindowRequested = Boolean(
    quoteCriticalAmount
    && Number(quoteCriticalAmount) > 0
    && !quoteContextCurrent
    && !quoteTerminalFailure,
  );
  const quoteCriticalWindowKey = quoteCriticalWindowRequested
    ? currentQuoteKey || [
        chainId,
        editedSide,
        tokenIn?.address.toLowerCase() ?? '',
        tokenOut?.address.toLowerCase() ?? '',
        quoteCriticalAmount,
      ].join(':')
    : '';
  const [quoteCriticalWindowTimedOutKey, setQuoteCriticalWindowTimedOutKey] = useState('');
  const quoteCriticalWindowActive = Boolean(
    quoteCriticalWindowKey
    && quoteCriticalWindowTimedOutKey !== quoteCriticalWindowKey,
  );
  const [approvalMode, setApprovalMode] = useState<SwapApprovalMode>(() => readSwapApprovalMode());
  const [expertModeEnabled, setExpertModeEnabled] = useState(false);
  const [recipientAddress, setRecipientAddress] = useState<Address>();
  const recipientRequestIdRef = useRef(0);
  const nativeWrapSelection = tokenIn && tokenOut ? getNativeWrapPair(chainId, tokenIn, tokenOut) : undefined;
  const expertRecipientActive = expertModeEnabled
    && isStandardOnchainSwapMode(activeSwapMode)
    && !nativeWrapSelection;
  const effectiveRecipient = expertRecipientActive ? recipientAddress : undefined;
  const submitAttempt = useSwapSubmitAttempt({
    chainId,
    account: wallet?.account,
    tokenIn: tokenIn?.address,
    tokenOut: tokenOut?.address,
    editedSide,
    payAmount,
    receiveAmount,
    recipient: effectiveRecipient,
    approvalMode,
  });
  useEffect(() => {
    void import('./expert-mode').then(({ getStoredExpertModeEnabled }) => {
      setExpertModeEnabled(getStoredExpertModeEnabled());
    });
  }, []);
  useEffect(() => {
    if (!isStandardOnchainSwapMode(activeSwapMode) && recipientAddress) setRecipientAddress(undefined);
  }, [activeSwapMode, recipientAddress]);
  const [activeInternalMatch, setActiveInternalMatch] = useState<InternalPoolMatch>();
  const [internalModeInitState, setInternalModeInitState] = useState<InternalModeInitState>();
  const [internalSettlementPreferenceState, setInternalSettlementPreferenceState] =
    useState<InternalSettlementPreferenceState>();
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [priceRefreshKey, setPriceRefreshKey] = useState(0);
  const [handlerTaxDetails, setHandlerTaxDetails] = useState<HandlerTaxResult | null>(null);
  const [handlerTaxLoading, setHandlerTaxLoading] = useState(false);
  const goPlusPromiseRef = useRef<Promise<GoPlusClient>>();
  const honeypotPromiseRef = useRef<Promise<HoneypotClient>>();
  const getGoPlusClient = useMemo(
    () => async () => {
      goPlusPromiseRef.current ??= import('../../../domains/risk/goplus').then(({ GoPlusClient }) => {
        return new GoPlusClient();
      });
      return goPlusPromiseRef.current;
    },
    [],
  );
  const getHoneypotClient = useMemo(
    () => async () => {
      honeypotPromiseRef.current ??= import('../../../domains/risk/honeypot').then(({ HoneypotClient }) => {
        return new HoneypotClient();
      });
      return honeypotPromiseRef.current;
    },
    [],
  );
  const { risk: tokenInRisk, loading: tokenInRiskLoading } = useTokenRisk({
    chainId,
    token: tokenIn,
    enabled: riskDetectionEnabled,
    getGoPlusClient,
    getHoneypotClient,
  });
  const { risk: tokenOutRisk, loading: tokenOutRiskLoading } = useTokenRisk({
    chainId,
    token: tokenOut,
    enabled: riskDetectionEnabled,
    getGoPlusClient,
    getHoneypotClient,
  });
  const [error, setError] = useState('');
  const transientQuoteErrorActiveRef = useRef(false);
  const setActionError = useCallback((next: StateUpdater<string>) => {
    transientQuoteErrorActiveRef.current = false;
    setError(next);
  }, []);
  const [quoteBlockingMessage, setQuoteBlockingMessage] = useState('');
  const [balancesByToken, setBalancesByToken] = useState<Record<string, string | undefined>>({});
  const payBalanceKey = wallet && tokenIn
    ? `${wallet.account.toLowerCase()}:${balanceTokenKey(tokenIn)}`
    : undefined;
  const receiveBalanceKey = wallet && tokenOut
    ? `${wallet.account.toLowerCase()}:${balanceTokenKey(tokenOut)}`
    : undefined;
  const balanceKeysRef = useRef<{ pay?: string; receive?: string }>({});
  balanceKeysRef.current = { pay: payBalanceKey, receive: receiveBalanceKey };
  const updateTokenBalance = (side: EditedSide, value: string | undefined): void => {
    const key = balanceKeysRef.current[side];
    if (!key) return;
    setBalancesByToken((current) => ({ ...current, [key]: value }));
  };
  const setPayBalance = (value: string | undefined) => updateTokenBalance('pay', value);
  const setReceiveBalance = (value: string | undefined) => updateTokenBalance('receive', value);
  const payBalance = payBalanceKey ? balancesByToken[payBalanceKey] : undefined;
  const receiveBalance = receiveBalanceKey ? balancesByToken[receiveBalanceKey] : undefined;
  const nativeMaxRequestRef = useRef(0);
  const nativeMaxSnapshotRef = useRef('');
  const nativeMaxContextRef = useRef('');
  nativeMaxContextRef.current = [
    chainId,
    wallet?.account.toLowerCase() ?? '',
    tokenIn?.address.toLowerCase() ?? '',
    tokenOut?.address.toLowerCase() ?? '',
    payBalance ?? '',
    activeSwapMode,
  ].join(':');
  const [balanceRefreshKey, setBalanceRefreshKey] = useState(0);
  const [tokenDialogState, setTokenDialogState] = useState<TokenDialogState | null>(null);
  const selectorSide = tokenDialogState?.mode === 'select' ? tokenDialogState.side : null;
  const manageOpen = tokenDialogState?.mode === 'manage';
  const manageReturnSide = tokenDialogState?.mode === 'manage' ? tokenDialogState.returnSide : null;
  const tokenSelectionTouchedRef = useRef(false);
  const clearAmountsAfterSelectionRef = useRef(false);
  const [selectionIntentRevision, setSelectionIntentRevision] = useState(0);
  const [primaryStaticContentReady, setPrimaryStaticContentReady] = useState(false);
  const swapRefreshHandleRef = useRef<RefreshTaskHandle | null>(null);
  const pendingSwapRefreshRunKeyRef = useRef('');
  const [quoteRefreshRequestRevision, setQuoteRefreshRequestRevision] = useState(0);
  const quoteInputBurstRef = useRef<QuoteInputBurstState>();
  const balanceDirtyKeyRef = useRef('');
  const readinessPrecheckKeyRef = useRef('');
  const [readinessPrecheckReadyKey, setReadinessPrecheckReadyKey] = useState('');
  const [allowanceSnapshotRevision, setAllowanceSnapshotRevision] = useState(0);
  const [allowanceSnapshot, setAllowanceSnapshot] = useState<SwapAllowanceSnapshot>();
  const handlerTaxRunKeyRef = useRef('');
  const latestSwapStatusRef = useRef<SwapStatus>('idle');
  const latestAccountAwareOutputIdentityRef = useRef('');
  const latestUnifiedDynamicSlippageIdentityRef = useRef('');
  const latestSwapAsyncContextRef = useRef<SwapAsyncContext>(
    buildSwapAsyncContext({ quoteKey: '', tokenIn: undefined, tokenOut: undefined, account: undefined }),
  );
  const [internalModeKind, setInternalModeKind] = useState<InternalPoolKind>();
  const [tokenSelectionReady, setTokenSelectionReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [approvalManagementOpen, setApprovalManagementOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [riskDialogSide, setRiskDialogSide] = useState<'in' | 'out'>();
  const [routeDetailsOpen, setRouteDetailsOpen] = useState(false);
  useEffect(() => {
    if (!klineEnabled) setChartOpen(false);
  }, [klineEnabled]);
  useEffect(() => {
    if (!riskDetectionEnabled) setRiskDialogSide(undefined);
  }, [riskDetectionEnabled]);
  const blockingModalOpen = selectorSide !== null
    || manageOpen
    || settingsOpen
    || approvalManagementOpen
    || (klineEnabled && chartOpen)
    || (riskDetectionEnabled && Boolean(riskDialogSide))
    || routeDetailsOpen;
  const tokenListRevalidateReady = useFirstScreenIdleReady(primaryStaticContentReady);
  const bannerAutoLoadReady = useFirstScreenIdleReady(
    primaryStaticContentReady,
    ANNOUNCEMENT_IDLE_MIN_DELAY_MS,
  );
  const tokenRankingBackgroundReady = useFirstScreenIdleReady(
    primaryStaticContentReady && rankingVisible && !quoteCriticalWindowActive,
    1_600,
  );
  const tokenBalancePrefetchReady = useFirstScreenIdleReady(
    primaryStaticContentReady && !quoteCriticalWindowActive,
    2_400,
  );
  const tokenRankingRuntimeReady = tokenRankingBackgroundReady || rankingRetry > 0;
  const SwapBanner = useLazyComponent(true, loadSwapBanner);
  const TokenSelector = useLazyComponent(selectorSide !== null, loadTokenSelector);
  const ManageTokensDialog = useLazyComponent(
    manageOpen || (selectorSide !== null && Boolean(TokenSelector)),
    loadManageTokensDialog,
  );
  const SwapSettingsDialog = useLazyComponent(settingsOpen, loadSwapSettingsDialog);
  const ApprovalManagementDialog = useLazyComponent(approvalManagementOpen, loadApprovalManagementDialog);
  const SwapChartDialog = useLazyComponent(klineEnabled && chartOpen, loadSwapChartDialog);
  const TokenRiskDialog = useLazyComponent(
    riskDetectionEnabled && Boolean(riskDialogSide),
    loadTokenRiskDialog,
  );
  const OnchainAdvancedRouteDialog = useLazyComponent(routeDetailsOpen, loadOnchainAdvancedRouteDialog);
  const TokenRankingPanel = useLazyComponent(rankingVisible && tokenRankingRuntimeReady, loadTokenRankingPanel);
  const InternalModeInitEffectHost = useLazyComponent(
    isInternalSwapMode(activeSwapMode),
    loadInternalModeInitEffectHost,
  );
  const gasSettings = useGasSpeedSettings({ chainId, wallet });
  const batchSettings = useBatchSettings({ wallet });
  latestSwapAsyncContextRef.current = buildSwapAsyncContext({
    quoteKey: currentQuoteKey,
    tokenIn,
    tokenOut,
    account: wallet?.account,
  });
  latestSwapStatusRef.current = status;

  useEffect(() => {
    props.onBlockingModalChange?.(blockingModalOpen);
  }, [blockingModalOpen, props.onBlockingModalChange]);

  useEffect(() => () => props.onBlockingModalChange?.(false), [props.onBlockingModalChange]);

  useEffect(() => {
    props.onQuoteCriticalWindowChange?.(quoteCriticalWindowActive);
  }, [props.onQuoteCriticalWindowChange, quoteCriticalWindowActive]);

  useEffect(
    () => () => props.onQuoteCriticalWindowChange?.(false),
    [props.onQuoteCriticalWindowChange],
  );

  useEffect(() => {
    if (!quoteCriticalWindowKey) {
      setQuoteCriticalWindowTimedOutKey('');
      return undefined;
    }
    const timeout = window.setTimeout(
      () => setQuoteCriticalWindowTimedOutKey(quoteCriticalWindowKey),
      QUOTE_CRITICAL_WINDOW_TIMEOUT_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [quoteCriticalWindowKey]);

  useEffect(() => setPrimaryStaticContentReady(false), [chainId]);

  const handlePrimaryStaticContentReady = useCallback(() => {
    setPrimaryStaticContentReady(true);
    props.onPrimaryStaticContentReady?.();
  }, [props.onPrimaryStaticContentReady]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setBannerLoading(true);
    setBannerError('');
    void loadBannerFeature()
      .then((runtime) => runtime.loadCachedActiveStaticBanner(controller.signal))
      .then((banners) => {
        if (!active) return;
        activeBannersRef.current = banners;
        setActiveBanners(banners);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setBannerLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [chainId]);

  useEffect(() => {
    const autoLoadRequested = bannerAutoLoadReady && !bannerAutoLoadedRef.current;
    const retryRequested = bannerRetry > handledBannerRetryRef.current;
    if (!autoLoadRequested && !retryRequested) return undefined;
    if (autoLoadRequested) bannerAutoLoadedRef.current = true;
    if (retryRequested) handledBannerRetryRef.current = bannerRetry;

    let active = true;
    if (!activeBannersRef.current?.length) setBannerLoading(true);
    setBannerError('');
    void loadBannerFeature()
      .then((runtime) => runtime.loadActiveStaticBanner({ refreshPayload: retryRequested }))
      .then((banners) => {
        if (!active) return;
        activeBannersRef.current = banners;
        setActiveBanners(banners);
      })
      .catch(() => {
        if (active && !activeBannersRef.current?.length) setBannerError(t('Failed to load banner'));
      })
      .finally(() => {
        if (active) setBannerLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bannerAutoLoadReady, bannerRetry]);

  const rankingTokenKey = useMemo(
    () => tokens
      .filter((token) => token.chainId === chainId)
      .map((token) => token.address.toLowerCase())
      .sort()
      .join('|'),
    [chainId, tokens],
  );

  useEffect(() => {
    if (!rankingVisible || !tokenRankingRuntimeReady) {
      return;
    }
    const controller = new AbortController();
    let active = true;
    const refreshPayload = rankingRetry > handledRankingRetryRef.current;
    if (refreshPayload) handledRankingRetryRef.current = rankingRetry;
    const visibleTokenAddresses = new Set(rankingTokenKey.split('|'));
    const runtimePromise = loadTokenRankingFeature();
    setRankingLoading(true);
    setRankingError('');
    void runtimePromise
      .then((runtime) => runtime.loadCachedActiveTokenRankings({ chainId, visibleTokenAddresses, signal: controller.signal }))
      .then((items) => {
        if (active && items.length > 0) {
          setRankingItems(items);
          setRankingLoading(false);
        }
      })
      .catch(() => undefined);
    const refreshRanking = () => {
      if (!active) return;
      void runtimePromise
        .then((runtime) => runtime.loadActiveTokenRankings({
          chainId,
          visibleTokenAddresses,
          signal: controller.signal,
          refreshPayload,
        }))
        .then((items) => {
          if (active) setRankingItems(items);
        })
        .catch(() => {
          if (active && !controller.signal.aborted) setRankingError(t('Failed to load token rankings'));
        })
        .finally(() => {
          if (active) setRankingLoading(false);
        });
    };
    const cancelIdleLoad = refreshPayload
      ? (() => {
          refreshRanking();
          return () => undefined;
        })()
      : requestDelayedRefreshIdleCallback(refreshRanking, 1_200, 300, 150, 'swap-token-ranking');
    return () => {
      active = false;
      cancelIdleLoad();
      controller.abort();
    };
  }, [chainId, rankingRetry, rankingTokenKey, rankingVisible, tokenRankingRuntimeReady]);

  const customTokens = useMemo(() => getCustomTokens(chainId), [chainId, tokens.length]);
  const activeAmount = editedSide === 'pay' ? payAmount : receiveAmount;
  const activeAmountRef = useRef(activeAmount);
  activeAmountRef.current = activeAmount;
  const pendingQuoteEstimateAmount = editedSide === 'pay' ? receiveAmount : payAmount;
  const pendingQuoteEstimateToken = editedSide === 'pay' ? tokenOut : tokenIn;
  const hasPendingQuoteEstimate =
    status === 'previewLoading' && hasPositiveDisplayAmount(pendingQuoteEstimateAmount, pendingQuoteEstimateToken);
  const quoteAction = deriveQuoteActionSnapshot({
    status,
    hasPendingQuoteEstimate,
    quoteBlockingMessage,
    error,
  });
  const previewHardExpiresAt = currentQuoteKey ? getCachedPreviewExpiresAt(currentQuoteKey) : undefined;
  const isPreviewFresh = Boolean(
    preview &&
      previewKey &&
      previewKey === currentQuoteKey &&
      executablePreviewKey === currentQuoteKey &&
      previewHardExpiresAt &&
      previewHardExpiresAt > Date.now(),
  );
  useEffect(() => {
    if (!previewHardExpiresAt) return undefined;
    const timeout = window.setTimeout(
      () => setQuoteFreshnessRevision((revision) => revision + 1),
      Math.max(0, previewHardExpiresAt - Date.now() + 1),
    );
    return () => window.clearTimeout(timeout);
  }, [previewHardExpiresAt]);
  const hasActiveAmount = Boolean(activeAmount && Number(activeAmount) > 0);
  const internalModeInitKey = useMemo(
    () => buildInternalModeInitKey({
      chainId,
      mode: activeSwapMode,
      match: activeInternalMatch,
      tokenIn,
      tokenOut,
      owner: wallet?.account,
    }),
    [activeInternalMatch, activeSwapMode, chainId, tokenIn, tokenOut, wallet?.account],
  );
  const currentInternalInitState = internalModeInitState?.key === internalModeInitKey
    ? internalModeInitState
    : undefined;
  const internalQuoteIntent = currentInternalInitState?.quoteIntent;
  const internalIntentEnabled = editedSide === 'pay' || unifiedRuntime;
  const internalAggregatorIntent = internalIntentEnabled
    ? currentInternalInitState?.aggregatorIntent
    : undefined;
  const internalModePairTokens = useMemo(() => {
    const state = currentInternalInitState;
    if (!state || !isInternalSwapMode(activeSwapMode)) return undefined;
    const mainToken = state.match.isSell ? tokenIn : tokenOut;
    if (!mainToken || !sameTokenAddress(mainToken.address, state.match.mainTokenAddress)) return undefined;
    return sameTokenAddress(mainToken.address, state.raisedToken.address)
      ? [mainToken]
      : [mainToken, state.raisedToken];
  }, [activeSwapMode, currentInternalInitState, tokenIn, tokenOut]);
  const internalIntentKey = internalIntentEnabled
    && currentInternalInitState?.aggregatorIntentKey
    || currentInternalInitState?.quoteIntentKey
    || '';
  const quoteDisplay = deriveQuoteDisplayState({
    hasActiveAmount,
    hasPreview: Boolean(preview),
    hasEstimate: estimatedQuoteActive,
    isPreviewExecutable: isPreviewFresh,
    isLoading: status === 'previewLoading',
    hasError: Boolean(error || quoteBlockingMessage),
  });
  const allowanceReadinessKey = useMemo(() => resolveSwapAllowanceReadinessKey({
    chainId,
    owner: wallet?.account,
    token: tokenIn,
    quote: quoteResult,
    previousReadyKey: readinessPrecheckReadyKey,
  }), [chainId, quoteResult, readinessPrecheckReadyKey, tokenIn, wallet?.account]);
  const allowanceContext = useMemo(() => resolveSwapAllowanceContext({
    chainId,
    owner: wallet?.account,
    token: tokenIn,
    quote: quoteResult,
  }), [chainId, quoteResult, tokenIn, wallet?.account]);
  const autoInternalTaxRateText =
    quoteResult?.internalDetails?.autoSlippageTaxRateText
    ?? lastInternalQuoteResult?.internalDetails?.autoSlippageTaxRateText
    ?? quoteResult?.internalDetails?.taxRateText
    ?? lastInternalQuoteResult?.internalDetails?.taxRateText;
  const thirdPartyTaxBps = isStandardOnchainSwapMode(activeSwapMode) && tokenIn && tokenOut
    ? resolveThirdPartyPairTaxBps({ tokenIn, tokenOut, tokenInRisk, tokenOutRisk }).buyTaxBps
    : undefined;
  const legacyAutoSlippageState = resolveAutoSlippageState({
    fallbackBps: manualSlippageBps,
    currentHandlerTaxDetails: handlerTaxDetails,
    thirdPartyTaxBps,
    internalTaxRateText: autoInternalTaxRateText,
  });
  const seedAutoSlippageActive = autoSlippageEnabled && legacyAutoSlippageState.available;
  const seedSlippageBps = seedAutoSlippageActive
    ? legacyAutoSlippageState.slippageBps
    : manualSlippageBps;
  const exactOutTaxBps = editedSide === 'receive'
    ? handlerTaxDetails?.trustedBuyTaxBps
    : undefined;
  const quoteSlippageBps = exactOutTaxBps !== undefined && seedAutoSlippageActive
    ? AUTO_SLIPPAGE_EXTRA_BPS
    : seedSlippageBps;
  const currentUnifiedRaw = isUnifiedV7RawQuote(quoteResult?.raw) ? quoteResult.raw : undefined;
  const accountSimulationBasePotential = Boolean(
    autoSlippageEnabled
    && wallet?.chainId === chainId
    && wallet.account
    && editedSide === 'pay'
    && currentQuoteKey
    && currentQuoteKey === executablePreviewKey
    && quoteResult?.sourceId === 'routefi'
    && quoteResult.requestKey === currentQuoteKey
    && tokenIn
    && tokenOut
    && payBalance !== undefined
    && !hasInsufficientSwapBalance(payAmount, payBalance),
  );
  const accountAwareOutputPotential = Boolean(
    accountSimulationBasePotential
    && chainId === 56,
  );
  const accountAwareOutputScopeKey = [
    autoSlippageEnabled ? 1 : 0,
    chainId,
    wallet?.chainId ?? '',
    wallet?.account?.toLowerCase() ?? '',
    effectiveRecipient?.toLowerCase() ?? '',
    editedSide,
    currentQuoteKey,
    executablePreviewKey,
    quoteResult?.sourceId ?? '',
    quoteResult?.requestKey ?? '',
    tokenIn?.address.toLowerCase() ?? '',
    tokenOut?.address.toLowerCase() ?? '',
    payAmount,
    payBalance ?? '',
    allowanceReadinessKey,
    allowanceSnapshot?.status ?? '',
    allowanceSnapshot?.revision ?? '',
    allowanceSnapshot?.status === 'ready' ? allowanceSnapshot.allowance.toString() : '',
  ].join(':');
  const accountAwareOutputDerivedScoped = accountAwareOutputDerived.scopeKey === accountAwareOutputScopeKey;
  const accountAwareOutputDerivedCurrent = accountAwareOutputDerivedScoped
    && accountAwareOutputDerived.quote === quoteResult;
  const accountAwareOutputScopedCache = accountAwareOutputDerivedScoped
    && hasDynamicSlippageCache(accountAwareOutputDerived.resolution)
    ? accountAwareOutputDerived
    : undefined;
  const accountAwareOutputRequest = accountAwareOutputDerivedCurrent
    ? accountAwareOutputDerived.request
    : undefined;
  latestAccountAwareOutputIdentityRef.current = accountAwareOutputRequest?.identity ?? '';
  const legacyAccountAwareOutputResolution: AccountAwareOutputResolution = accountAwareOutputDerivedCurrent
    ? accountAwareOutputDerived.resolution
    : accountAwareOutputPotential
      ? accountAwareOutputScopedCache?.resolution
        ?? { status: 'pending', identity: accountAwareOutputScopeKey }
      : { status: 'ineligible' };
  const legacyAccountAwareOutputKey = accountAwareOutputDerivedCurrent
    ? accountAwareOutputDerived.resolutionKey
    : accountAwareOutputPotential
      ? accountAwareOutputScopedCache?.resolutionKey
        ?? `pending:${accountAwareOutputScopeKey}`
      : 'ineligible';

  const derivedUnifiedRaw = isUnifiedV7RawQuote(unifiedDynamicSlippageDerived.quote?.raw)
    ? unifiedDynamicSlippageDerived.quote.raw
    : undefined;
  const unifiedScopeRaw = currentUnifiedRaw ?? derivedUnifiedRaw;
  const unifiedDynamicSlippageScopeKey = [
    chainId,
    wallet?.account?.toLowerCase() ?? '',
    effectiveRecipient?.toLowerCase() ?? '',
    tokenIn?.address.toLowerCase() ?? '',
    tokenOut?.address.toLowerCase() ?? '',
    payAmount,
    allowanceSnapshot?.revision ?? '',
    unifiedScopeRaw?.executionPlan.mainRoute.routeHash.toLowerCase() ?? '',
  ].join(':');
  const unifiedDynamicSlippageDerivedCurrent =
    unifiedDynamicSlippageDerived.scopeKey === unifiedDynamicSlippageScopeKey;
  const unifiedDynamicSlippageRequest = unifiedDynamicSlippageDerivedCurrent
    ? unifiedDynamicSlippageDerived.request
    : undefined;
  latestUnifiedDynamicSlippageIdentityRef.current = unifiedDynamicSlippageRequest?.identity ?? '';
  const unifiedDynamicRuntimeActive = Boolean(
    unifiedRuntime
    && activeSwapMode === 'unified'
    && editedSide === 'pay',
  );
  const unifiedDynamicSlippageResolution: UnifiedDynamicSlippageResolution =
    unifiedDynamicSlippageDerivedCurrent
      ? unifiedDynamicSlippageDerived.resolution
      : { status: 'ineligible' };
  const unifiedDynamicSlippageKey = unifiedDynamicSlippageDerivedCurrent
    ? unifiedDynamicSlippageDerived.resolutionKey
    : 'ineligible';
  const dynamicSlippageResolution: DynamicSlippageResolutionView = unifiedDynamicRuntimeActive
    ? unifiedDynamicSlippageResolution
    : legacyAccountAwareOutputResolution;
  const accountAwareOutputKey = unifiedDynamicRuntimeActive
    ? unifiedDynamicSlippageKey
    : legacyAccountAwareOutputKey;
  const activeDynamicSlippageRequest = unifiedDynamicRuntimeActive
    ? unifiedDynamicSlippageRequest
    : accountAwareOutputRequest;
  const latestDynamicSlippageIdentityRef = unifiedDynamicRuntimeActive
    ? latestUnifiedDynamicSlippageIdentityRef
    : latestAccountAwareOutputIdentityRef;
  const effectiveSlippage = resolveEffectiveSlippage({
    autoSlippageEnabled,
    manualSlippageBps,
    legacyAuto: legacyAutoSlippageState,
    accountOutput: dynamicSlippageResolution,
  });
  const effectiveSlippageBps = effectiveSlippage.slippageBps;
  const quoteRequestSlippageBps = internalAggregatorIntent || unifiedDynamicRuntimeActive
    ? effectiveSlippageBps
    : quoteSlippageBps;
  const autoSlippageActive = effectiveSlippage.source === 'account-simulation'
    || effectiveSlippage.source === 'legacy-auto';
  const autoSlippageLoading = Boolean(
    autoSlippageEnabled
    && hasActiveAmount
    && (
      status === 'previewLoading'
      || handlerTaxLoading
      || dynamicSlippageResolution.status === 'pending'
    ),
  );
  const autoSlippageFailed = autoSlippageEnabled
    && !autoSlippageLoading
    && effectiveSlippage.source === 'manual-fallback';
  useEffect(() => {
    const deadline = accountAwareOutputState.status === 'ready'
      ? accountAwareOutputState.snapshot.expiresAt
      : accountAwareOutputState.status === 'unavailable' || accountAwareOutputState.status === 'blocked'
        ? accountAwareOutputState.retryAt
        : undefined;
    if (!deadline) return undefined;
    const timeout = window.setTimeout(
      () => setAccountAwareOutputFreshnessRevision((revision) => revision + 1),
      Math.max(0, deadline - Date.now() + 1),
    );
    return () => window.clearTimeout(timeout);
  }, [accountAwareOutputState]);
  const valuation: ValuationResult | undefined = useMemo(() => {
    if (!tokenIn || !tokenOut) return undefined;
    return calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: safeDecimalToUnits(payAmount, tokenIn.decimals),
      amountOutUnits:
        safeDecimalToUnits(receiveAmount, tokenOut.decimals) ??
        preview?.expectedAmountOut ??
        preview?.requestedAmountOut,
      prices,
    });
  }, [tokenIn, tokenOut, payAmount, receiveAmount, preview, prices]);
  const onchainFeeModePolicy = useMemo(() => {
    if (!tokenIn || !tokenOut) return undefined;
    return resolveOnchainQuoteFeeModePolicy(
      chainId,
      tokenIn.address,
      tokenOut.address,
      Boolean(tokenIn.v2Routing || tokenOut.v2Routing),
    );
  }, [chainId, tokenIn, tokenOut]);
  const pollingQuoteContext = useMemo(() => {
    if (!tokenIn || !tokenOut || !hasActiveAmount || !onchainFeeModePolicy) return undefined;
    const feeMode =
      isStandardOnchainSwapMode(activeSwapMode)
        ? onchainFeeModePolicy.allowed
          ? onchainFeeModePolicy.feeMode
          : undefined
        : 'FROM_INPUT';
    if (!feeMode) return undefined;
    const quoteSide = quoteSideFromEditedSide(editedSide);
    return {
      chainId,
      inputToken: tokenIn,
      outputToken: tokenOut,
      payAmount,
      receiveAmount,
      quoteSide: toSourceQuoteSide(quoteSide),
      slippageBps: quoteRequestSlippageBps,
      feeMode,
      feeConfigVersion: getChain(chainId).feeConfigVersion,
      exactOutTaxBps,
      account: wallet?.account,
      internalIntent: internalQuoteIntent,
      internalAggregatorIntent,
    };
  }, [
    activeSwapMode,
    chainId,
    editedSide,
    exactOutTaxBps,
    hasActiveAmount,
    internalQuoteIntent,
    internalAggregatorIntent,
    payAmount,
    receiveAmount,
    quoteRequestSlippageBps,
    onchainFeeModePolicy,
    tokenIn,
    tokenOut,
    wallet?.account,
  ]);
  const quotePollingSubmitting = shouldPauseQuotePolling(submitAttempt.state.phase);
  const readinessPrecheckKey = useMemo(() => {
    if (expertRecipientActive && !effectiveRecipient) return '';
    if (!wallet || !tokenIn || !tokenOut || !quoteResult || quoteResult.sourceId === 'native-wrap') return '';
    if (executablePreviewKey !== currentQuoteKey
      || !['previewLoading', 'previewReady', 'approveReady', 'approvalPending', 'readyToSwap'].includes(status)) return '';
    if (quoteResult.requestKey !== currentQuoteKey) return '';
    const approvalAmount =
      quoteResult.inputAmount ??
      quoteResult.preview?.requiredAmountIn ??
      quoteResult.preview?.maxAmountIn ??
      '';
    const keyParts: Array<string | number> = [
      chainId,
      currentQuoteKey,
      tokenIn.address.toLowerCase(),
      tokenOut.address.toLowerCase(),
      quoteResult.sourceId,
      wallet.account.toLowerCase(),
      approvalAmount,
      approvalMode,
      allowanceSnapshotRevision,
      effectiveSlippageBps,
      effectiveSlippage.source,
      accountAwareOutputKey,
    ];
    if (effectiveRecipient) keyParts.push(effectiveRecipient.toLowerCase(), recipientRequestIdRef.current);
    return keyParts.join(':');
  }, [
    chainId,
    approvalMode,
    accountAwareOutputKey,
    allowanceSnapshotRevision,
    currentQuoteKey,
    executablePreviewKey,
    expertRecipientActive,
    effectiveRecipient,
    effectiveSlippage.source,
    effectiveSlippageBps,
    quoteResult,
    status,
    tokenIn,
    tokenOut,
    wallet,
  ]);
  const balanceDirtyKey = useMemo(() => {
    if (!wallet || (!tokenIn && !tokenOut)) return '';
    return [
      chainId,
      wallet.account.toLowerCase(),
      tokenIn?.address.toLowerCase() ?? '',
      tokenOut?.address.toLowerCase() ?? '',
      balanceRefreshKey,
    ].join(':');
  }, [balanceRefreshKey, chainId, tokenIn, tokenOut, wallet]);
  const aggregatorRouteRequiresOrdinaryLeg =
    currentInternalInitState?.aggregatorRouteRequiresOrdinaryLeg === true;
  // BSC Unified V7 支持四类内盘 Exact Output；其他 EVM 链继续保持原有只读边界。
  const receiveInputReadonly = isInternalReceiveInputReadonly(
    activeSwapMode,
    internalQuoteIntent?.executionRoute,
    aggregatorRouteRequiresOrdinaryLeg,
    unifiedRuntime,
  );
  const displayQuoteResult = selectDisplayQuoteResult({
    hasActiveAmount,
    quoteResult,
    lastInternalQuoteResult,
  });
  const { triggerPostTxRefresh } = usePostTxRefresh({
    chainId,
    walletAccount: wallet?.account,
    tokenIn,
    tokenOut,
    quoteResult,
    displayQuoteResult,
    selectionPoolKinds,
    onBalances: (balances) => {
      setPayBalance(balances.payBalance);
      setReceiveBalance(balances.receiveBalance);
    },
    onPrices: (nextPrices) => {
      setPriceRefreshKey((key) => key + 1);
      setPrices(nextPrices);
    },
    onFallbackBalanceRefresh: () => setBalanceRefreshKey((key) => key + 1),
    onForceBalanceRefresh: (account, changedTokens) => {
      void loadTokenBalancePrefetchRuntime()
        .then((runtime) => runtime.prefetchTokenListBalances({
          owner: account,
          tokens: changedTokens,
          preferredTokens: changedTokens,
          force: true,
        }))
        .catch(() => undefined);
    },
  });
  const OnchainSubmitTrackingEffectHost = useLazyComponent(
    Boolean(wallet),
    loadOnchainSubmitTrackingEffectHost,
  );
  const RouteFiRouteDiscoveryEffectHost = useLazyComponent(
    !unifiedRuntime,
    loadRouteFiRouteDiscoveryEffectHost,
  );
  const SwapAllowanceLifecycleHost = useLazyComponent(
    Boolean(wallet),
    loadSwapAllowanceLifecycleHost,
  );
  const UnifiedDynamicSlippageHost = useLazyComponent(
    Boolean(wallet) && unifiedRuntime,
    loadUnifiedDynamicSlippageHost,
  );
  const QuoteDetails = useLazyComponent(
    hasActiveAmount && !quoteCriticalWindowActive,
    loadQuoteDetails,
  );
  const RecipientField = useLazyComponent(expertRecipientActive, loadRecipientField);
  const routeDetailsRoute = getOnchainRouteFromQuoteResult(displayQuoteResult);
  const nativeWrapPair = displayQuoteResult?.sourceId === 'native-wrap' ? nativeWrapSelection : undefined;
  const activeDynamicDerivedCurrent = unifiedDynamicRuntimeActive
    ? unifiedDynamicSlippageDerivedCurrent
    : accountAwareOutputDerivedCurrent;
  const activeDynamicPotential = unifiedDynamicRuntimeActive
    ? Boolean(unifiedDynamicSlippageRequest)
    : accountAwareOutputPotential;
  const accountProtectionRequired = activeDynamicDerivedCurrent
    ? Boolean(activeDynamicSlippageRequest)
    : activeDynamicPotential;
  const accountProtectionReady = accountProtectionRequired
    ? effectiveSlippage.source === 'account-simulation'
      || dynamicSlippageResolution.status === 'unavailable'
    : undefined;
  const accountProtectionBlockedMessage = dynamicSlippageResolution.status === 'blocked'
    ? dynamicSlippageResolution.reason === 'zero-output'
      ? t('The simulated actual received amount is zero. This trade has been blocked.')
      : t('The required automatic slippage exceeds 80%. This trade has been blocked.')
    : undefined;
  const manualFallbackSubmitText = effectiveSlippage.source === 'manual-fallback'
    ? t('Execute trade with {{slippage}}% slippage', {
        slippage: formatSlippagePercentFromBps(effectiveSlippageBps),
      })
    : undefined;
  const submitText = nativeWrapSubmitText(nativeWrapPair, tokenIn)
    ?? manualFallbackSubmitText;
  const selectionPoolTypeTokens = useMemo(
    () => uniqueNonCommonHandlerTokens([tokenIn, tokenOut]),
    [tokenIn, tokenOut],
  );
  const selectionPoolTypeKey = useMemo(
    () =>
      selectionPoolTypeTokens.length
        ? `${chainId}:${selectionPoolTypeTokens.map((token) => token.address.toLowerCase()).sort().join(',')}`
        : '',
    [chainId, selectionPoolTypeTokens],
  );
  const selectionTaxTokens = useMemo(
    () => uniqueHandlerTaxTokens([tokenIn, tokenOut]),
    [tokenIn, tokenOut],
  );
  const selectionTaxRoutesKey = useMemo(
    () =>
      selectionTaxTokens.length
        ? [
            chainId,
            selectionTaxTokens.map((token) => token.address.toLowerCase()).sort().join(','),
            wallet?.account?.toLowerCase() ?? '',
            getChain(chainId).feeConfigVersion,
            selectionIntentRevision,
          ].join(':')
        : '',
    [chainId, selectionIntentRevision, selectionTaxTokens, wallet?.account],
  );
  const HandlerTaxEffectHost = useLazyComponent(
    hasActiveAmount || Boolean(selectionTaxRoutesKey),
    loadHandlerTaxEffectHost,
  );
  const pricePoolKindsReady = isPricePoolKindsReadyForSwap({
    selectionPoolTypeKey,
    selectionPoolKindReadyKey,
    hasDisplayQuoteResult: Boolean(displayQuoteResult),
  });
  const knownPricePoolKinds = useMemo(
    () => buildKnownHandlerPoolKinds([tokenIn, tokenOut], displayQuoteResult, selectionPoolKinds, pricePoolKindsReady),
    [displayQuoteResult, pricePoolKindsReady, selectionPoolKinds, tokenIn, tokenOut],
  );
  const activePriceTokens = useMemo(
    () => [tokenIn, tokenOut].filter((token): token is Token => Boolean(token)),
    [tokenIn, tokenOut],
  );
  const tokenPriceKey = useMemo(
    () => pricePoolKindsReady && activePriceTokens.length
      ? buildTokenPricePollingCacheKey(chainId, activePriceTokens, knownPricePoolKinds)
      : '',
    [activePriceTokens, chainId, knownPricePoolKinds, pricePoolKindsReady],
  );

  useEffect(() => {
    if (tokenPriceKey) setPrices(getCachedPrices(tokenPriceKey) ?? {});
    else setPrices({});
  }, [tokenPriceKey]);

  useSwapRefreshEffect({
    activePriceTokens,
    activeSwapMode,
    approvalMode,
    allowanceReadinessKey,
    allowanceContext,
    allowanceRefreshIntervalMs: Math.max(getChainRefreshIntervalMs(chainId), 15_000),
    balanceDirtyKey,
    baseSlippageBps: effectiveSlippageBps,
    accountAwareOutputRequest,
    accountAwareOutputResolution: legacyAccountAwareOutputResolution,
    unifiedDynamicSlippageRequest,
    unifiedDynamicSlippageResolution,
    chainId,
    currentQuoteKey,
    estimatedQuoteActive,
    hasActiveAmount,
    internalModeInitKey,
    internalModeInitState,
    isPreviewFresh,
    knownPricePoolKinds,
    pollingQuoteContext,
    previewKey,
    quotePollingSubmitting,
    quoteRefreshRequestRevision,
    quoteResult,
    refreshDefaultGasPrice: wallet && gasSettings.selectedGasSpeed === 'default'
      ? gasSettings.refreshDefaultGasPriceInBackground
      : undefined,
    readinessPrecheckKey,
    onchainRecipient: effectiveRecipient,
    status,
    tokenIn,
    tokenOut,
    tokenPriceKey,
    wallet,
    balanceDirtyKeyRef,
    latestSwapAsyncContextRef,
    latestSwapStatusRef,
    latestAccountAwareOutputIdentityRef,
    latestUnifiedDynamicSlippageIdentityRef,
    submitAttemptRef: submitAttempt.current,
    pendingSwapRefreshRunKeyRef,
    readinessPrecheckKeyRef,
    swapRefreshHandleRef,
    setCurrentQuoteKey,
    clearTransientQuoteError: () => {
      if (!transientQuoteErrorActiveRef.current) return;
      transientQuoteErrorActiveRef.current = false;
      setError('');
    },
    setTransientQuoteError: (next) => {
      transientQuoteErrorActiveRef.current = true;
      setError(next);
    },
    setEstimatedQuoteActive,
    setExecutablePreviewKey,
    setFinalQuote,
    setInternalModeKind,
    clearInit: setInternalModeInitState,
    setLastInternalQuoteResult,
    setPayAmount,
    setPayBalance,
    setPreview,
    setPreviewKey,
    setPriceRefreshKey,
    setPrices,
    setQuoteBlockingMessage,
    setQuotePollingActive,
    setQuoteRate,
    setQuoteResult,
    setReadinessPrecheckReadyKey,
    setReceiveAmount,
    setReceiveBalance,
    setStatus,
    setAccountAwareOutputState,
    setUnifiedDynamicSlippageState,
    reselect: requestInteractiveSelectionWarmup,
  });

  function updateManualSlippageBps(bps: number): void {
    const nextBps = clampSlippageBps(bps);
    clearQuoteBlockingMessage();
    setAutoSlippageEnabled(false);
    setAccountAwareOutputState({ status: 'idle' });
    setUnifiedDynamicSlippageState({ status: 'idle' });
    storeAutoSlippageEnabled(false);
    setManualSlippageBps(nextBps);
    storeSlippageBps(nextBps);
    requestInteractiveSelectionWarmup();
  }

  function updateAutoSlippageEnabled(enabled: boolean): void {
    clearQuoteBlockingMessage();
    setAccountAwareOutputState({ status: 'idle' });
    setUnifiedDynamicSlippageState({ status: 'idle' });
    setAutoSlippageEnabled(enabled);
    storeAutoSlippageEnabled(enabled);
    requestInteractiveSelectionWarmup();
  }

  function clearQuoteBlockingMessage(): void {
    setQuoteBlockingMessage('');
  }

  function resetAmountsAfterApprovalModeChange(): void {
    // 精准/无限授权对应不同的 required amount 决策，切换时不能让旧金额、旧报价或
    // 尚未完成的原生币 MAX 计算跨模式回填。
    nativeMaxRequestRef.current += 1;
    nativeMaxSnapshotRef.current = '';
    latestSwapAsyncContextRef.current = buildSwapAsyncContext({
      quoteKey: '',
      tokenIn,
      tokenOut,
      account: wallet?.account,
    });
    pendingSwapRefreshRunKeyRef.current = '';
    quoteInputBurstRef.current = undefined;
    setEditedSide('pay');
    setPayAmount('');
    setReceiveAmount('');
    setStatus('idle');
    setPreview(undefined);
    setQuoteResult(undefined);
    setPreviewKey('');
    setCurrentQuoteKey('');
    setExecutablePreviewKey('');
    setEstimatedQuoteActive(false);
    setFinalQuote(undefined);
    setError('');
    clearQuoteBlockingMessage();
  }

  function requestInteractiveSelectionWarmup(): void {
    setSelectionIntentRevision((revision) => revision + 1);
  }

  function preloadAmountInputRuntime(): void {
    const runtimePromises: Promise<unknown>[] = [
      loadHandlerTaxEffectHost(),
      preloadSwapRefreshRuntime(),
      preloadSelectionOrchestratorRuntime(chainId),
    ];
    if (!unifiedRuntime) runtimePromises.push(preloadRouteFiRouteDiscovery());
    void Promise.all(runtimePromises).catch(() => undefined);
  }

  useEffect(() => {
    if (!clearAmountsAfterSelectionRef.current) return;
    clearAmountsAfterSelectionRef.current = false;
    setPayAmount('');
    setReceiveAmount('');
  }, [selectionIntentRevision]);

  useEffect(() => {
    let ignore = false;
    tokenSelectionTouchedRef.current = false;
    const initialTokens = initialTokenList(chainId);
    const awaitTokenListBeforePersisting = hasUnresolvedStoredTokenSelection(chainId, initialTokens);
    const selected = resolveStoredTokenSelection(chainId, initialTokens);
    setTokens(initialTokens);
    setTokenIn(selected.tokenIn);
    setTokenOut(selected.tokenOut);
    setTokenSelectionReady(!awaitTokenListBeforePersisting);
    if (!awaitTokenListBeforePersisting) return undefined;
    void loadSwapTokenListRuntime()
      .then((runtime) => runtime.loadSwapTokenList(chainId))
      .then((merged) => {
        if (ignore) return;
        setTokens(merged);
        if (!tokenSelectionTouchedRef.current) {
          const nextSelected = resolveStoredTokenSelection(chainId, merged);
          setTokenIn(nextSelected.tokenIn);
          setTokenOut(nextSelected.tokenOut);
          return;
        }
        setTokenIn((current) => refreshTokenFromList(current, merged));
        setTokenOut((current) => refreshTokenFromList(current, merged));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!ignore) setTokenSelectionReady(true);
      });
    return () => {
      ignore = true;
    };
  }, [chainId]);

  useEffect(() => {
    if (selectorSide === null && !tokenListRevalidateReady) return;
    const controller = new AbortController();
    let active = true;
    void loadSwapTokenListRuntime()
      .then(async (runtime) => {
        const cached = await runtime.loadSwapTokenList(chainId);
        if (active) {
          setTokens(cached);
          setTokenIn((current) => refreshTokenFromList(current, cached));
          setTokenOut((current) => refreshTokenFromList(current, cached));
        }
        return runtime.refreshIfChanged(chainId, tokensRef.current, controller.signal);
      })
      .then((merged) => {
        if (!active || !merged) return;
        setTokens(merged);
        setTokenIn((current) => refreshTokenFromList(current, merged));
        setTokenOut((current) => refreshTokenFromList(current, merged));
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [chainId, selectorSide !== null, tokenListRevalidateReady]);

  useEffect(() => {
    if ((!tokenBalancePrefetchReady && selectorSide === null) || !wallet?.account || !tokens.length) return undefined;
    const balanceTokens = tokens.filter((token) => token.chainId === chainId);
    if (!balanceTokens.length) return undefined;
    let active = true;
    const startPrefetch = () => {
      if (!active) return;
      void loadTokenBalancePrefetchRuntime()
        .then((runtime) => runtime.prefetchTokenListBalances({
          owner: wallet.account,
          tokens: balanceTokens,
          preferredTokens: [tokenIn, tokenOut].filter((token) => token?.chainId === chainId),
          rankingAddresses: rankingItems.map((item) => item.address),
          isCancelled: () => !active,
        }))
        .catch(() => undefined);
    };
    startPrefetch();
    return () => {
      active = false;
    };
  }, [chainId, rankingItems, selectorSide !== null, tokenBalancePrefetchReady, tokenIn?.address, tokenOut?.address, tokens, wallet?.account]);

  useEffect(() => {
    if (!tokenSelectionReady) return;
    if (!tokenIn || !tokenOut) return;
    if (tokenIn.chainId !== chainId || tokenOut.chainId !== chainId) return;
    storeTokenSelection(chainId, tokenIn, tokenOut);
  }, [chainId, tokenIn, tokenOut, tokenSelectionReady]);

  useEffect(() => {
    setLastInternalQuoteResult(undefined);
  }, [chainId, tokenIn?.address, tokenOut?.address]);

  useSelectionOrchestratorEffect({
    chainId,
    tokenIn,
    tokenOut,
    owner: wallet?.account,
    quoteSide: toSourceQuoteSide(quoteSideFromEditedSide(editedSide)),
    tokenSelectionReady,
    interactiveRevision: selectionIntentRevision,
    primaryContentReady: primaryStaticContentReady,
    selectionPoolTypeKey,
    selectionTaxRoutesKey,
    selectionTaxReverseRouteCacheRef,
    balanceDirtyKey,
    slippageBps: seedSlippageBps,
    activeAmountRef,
    balanceDirtyKeyRef,
    setActiveSwapMode,
    setActiveInternalMatch,
    setInternalModeInitState,
    setInternalModeKind,
    setSelectionPoolKinds,
    setSelectionPoolKindReadyKey,
    setV2Revision,
    setSelectionTaxRoutesByToken,
    setSelectionTaxRoutesReadyKey,
    setError: setActionError,
    setPayBalance,
    setReceiveBalance,
    setQuoteRate,
  });

  useEffect(() => {
    if (
      !wallet
      || !tokenIn
      || tokenIn.address.toLowerCase() === ZERO_ADDRESS
      || !isStandardOnchainSwapEnabled(chainId)
      || (!unifiedRuntime && (
        !isStandardOnchainSwapMode(activeSwapMode)
        || selectionPoolKindReadyKey !== selectionPoolTypeKey
      ))
    ) return;
    void loadAllowancePreloadRuntime()
      .then((runtime) => runtime.preloadOnchainAllowance({
        chainId,
        owner: wallet.account,
        token: tokenIn.address,
      }))
      .catch(() => undefined);
  }, [activeSwapMode, chainId, selectionPoolKindReadyKey, selectionPoolTypeKey, tokenIn, wallet?.account]);

  useEffect(() => {
    const previousQuoteResult = quoteResult;
    pendingSwapRefreshRunKeyRef.current = '';
    setFinalQuote(undefined);
    // 金额变化只释放 amount-specific 预检运行 key；稳定 allowance readiness 继续按 owner/token/spender 复用。
    readinessPrecheckKeyRef.current = '';
    setExecutablePreviewKey('');
    setError('');
    clearQuoteBlockingMessage();
    setQuoteResult(undefined);

    if (!tokenIn || !tokenOut) {
      return;
    }
    if (receiveInputReadonly && editedSide === 'receive') {
      setStatus('idle');
      setPreview(undefined);
      setReceiveAmount('');
      setEstimatedQuoteActive(false);
      return;
    }
    if (!activeAmount || Number(activeAmount) <= 0) {
      quoteInputBurstRef.current = undefined;
      setStatus('idle');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setEstimatedQuoteActive(false);
      return;
    }

    const feeMode =
      isStandardOnchainSwapMode(activeSwapMode)
        ? onchainFeeModePolicy?.allowed
          ? onchainFeeModePolicy.feeMode
          : undefined
        : 'FROM_INPUT';
    if (!feeMode) {
      setStatus('quoteUnavailable');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setEstimatedQuoteActive(false);
      setQuoteBlockingMessage(t('At least one side of the trading pair must be a common token.'));
      return;
    }

    const quoteSide = quoteSideFromEditedSide(editedSide);
    let request;
    try {
      request = buildPreviewRequest({
        chainId,
        tokenIn,
        tokenOut,
        payAmount,
        receiveAmount,
        quoteSide,
        slippageBps: quoteRequestSlippageBps,
        feeMode,
        feeConfigVersion: getChain(chainId).feeConfigVersion,
        exactOutTaxBps,
        internalIntentKey,
      });
    } catch (requestError) {
      setStatus('quoteUnavailable');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setEstimatedQuoteActive(false);
      setQuoteBlockingMessage(
        requestError instanceof Error ? requestError.message : t('Enter a valid number'),
      );
      return;
    }
    const quoteKey = buildQuoteCacheKey(request);
    setCurrentQuoteKey(quoteKey);

    const projectionCandidate = previousQuoteResult?.raw as {
      executionProvider?: string;
      effectiveSlippageBps?: number;
    } | undefined;
    if (
      internalAggregatorIntent
      && projectionCandidate?.executionProvider === 'bsc-internal-aggregator-v1'
      && projectionCandidate.effectiveSlippageBps !== quoteRequestSlippageBps
    ) {
      let cancelled = false;
      const refreshAfterProjectionFailure = () => {
        if (!cancelled) requestExecutableQuoteRefresh(quoteKey);
      };
      void preloadSwapRefreshRuntime()
        .then(({ reprojectFreshBscInternalAggregatorQuote }) => {
          if (cancelled) return;
          const locallyReprojected = reprojectFreshBscInternalAggregatorQuote({
            quote: previousQuoteResult,
            requestKey: quoteKey,
            amountIn: request.amountIn,
            slippageBps: quoteRequestSlippageBps,
            inputTokenAddress: tokenIn.address,
            outputTokenAddress: tokenOut.address,
            account: wallet?.account,
            intent: internalAggregatorIntent,
          });
          if (!locallyReprojected?.preview) {
            refreshAfterProjectionFailure();
            return;
          }
          setQuoteResult(locallyReprojected);
          setPreview(locallyReprojected.preview);
          setPreviewKey(quoteKey);
          setExecutablePreviewKey(quoteKey);
        })
        .catch(refreshAfterProjectionFailure);
      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    setStatus('previewLoading');
    const cachedPreview = getCachedPreview(quoteKey);
    if (cachedPreview) {
      setPreview(cachedPreview);
      setPreviewKey(quoteKey);
      if (quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(cachedPreview, tokenIn, tokenOut));
      else setPayAmount(previewInput(cachedPreview, tokenIn, tokenOut));
    }
    const pairKey = `${chainId}:${tokenIn.address.toLowerCase()}:${tokenOut.address.toLowerCase()}`;
    const delayDecision = resolveQuoteRequestDelay({
      hasUsableRate: isQuoteRateUsable(quoteRateRef.current, {
        chainId,
        tokenIn: tokenIn.address,
        tokenOut: tokenOut.address,
        quoteSide,
      }),
      pairKey,
      now: Date.now(),
      previousBurst: quoteInputBurstRef.current,
    });
    quoteInputBurstRef.current = delayDecision.nextBurst;
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      const handle = swapRefreshHandleRef.current;
      if (handle) {
        handle.runNow();
        return;
      }
      // 极端情况下 effect 注册顺序晚于 debounce，到任务注册后补跑同一个 quote key。
      pendingSwapRefreshRunKeyRef.current = quoteKey;
    }, delayDecision.delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (pendingSwapRefreshRunKeyRef.current === quoteKey) pendingSwapRefreshRunKeyRef.current = '';
    };
  }, [
    activeAmount,
    activeSwapMode,
    chainId,
    editedSide,
    exactOutTaxBps,
    internalIntentKey,
    internalAggregatorIntent,
    internalModeKind,
    receiveInputReadonly,
    quoteRequestSlippageBps,
    onchainFeeModePolicy,
    tokenIn,
    tokenOut,
    v2SelectionRevision,
    wallet?.account,
  ]);

  function requestExecutableQuoteRefresh(expectedQuoteKey?: string): void {
    const requestedQuoteKey = expectedQuoteKey || currentQuoteKey;
    readinessPrecheckKeyRef.current = '';
    setFinalQuote(undefined);
    setExecutablePreviewKey('');
    setStatus('previewLoading');
    if (requestedQuoteKey) pendingSwapRefreshRunKeyRef.current = requestedQuoteKey;
    if (expectedQuoteKey && expectedQuoteKey !== currentQuoteKey) {
      latestSwapAsyncContextRef.current = buildSwapAsyncContext({
        quoteKey: expectedQuoteKey,
        tokenIn,
        tokenOut,
        account: wallet?.account,
      });
      setCurrentQuoteKey(expectedQuoteKey);
    }
    // 通过独立 revision 唤醒稳定注册的报价任务；任务在执行时读取最新状态，
    // 避免状态刷新期间替换 scheduler handle 或重复建立报价周期。
    setQuoteRefreshRequestRevision((revision) => revision + 1);
  };

  const allowanceReadinessActive = Boolean(
    hasActiveAmount
    && tokenIn
    && tokenIn.address.toLowerCase() !== ZERO_ADDRESS
    && activeSwapMode !== 'native-wrap',
  );
  const swapAllowanceReady = Boolean(
    allowanceContext
    && allowanceReadinessKey
    && readinessPrecheckReadyKey === allowanceReadinessKey,
  );
  const allowanceBatchPath = Boolean(
    finalQuote?.needApprove
      && batchSettings.gasSavingEnabled
      && batchSettings.gasSavingSupported
      && !accountProtectionRequired,
  );
  const atomicApprovalBatchEligible = batchSettings.gasSavingEnabled
    && !(accountProtectionRequired && Boolean(finalQuote?.needApprove));
  const submitCapabilityReady = resolveSwapSubmitCapabilityReady({
    finalQuoteNeedApprove: Boolean(finalQuote?.needApprove),
    atomicApprovalBatchEligible,
    gasSavingChecking: batchSettings.gasSavingChecking,
  });
  const onchainGasPriceReadinessActive = Boolean(
    hasActiveAmount
    && isStandardOnchainSwapMode(activeSwapMode),
  );
  const approvalUiContextKey = currentQuoteKey
    && !nativeWrapSelection
    && finalQuote?.needApprove !== false
    && allowanceReadinessKey
    ? currentQuoteKey + approvalMode + allowanceReadinessKey
    : '';
  const approvalState = useSwapApprovalUiState(
    approvalUiContextKey,
    finalQuote?.approval?.decision.plan,
    allowanceReadinessActive
      ? swapAllowanceReady
      : Boolean(finalQuote?.approval?.decision.plan),
  );
  const balanceReady = wallet && tokenIn && hasActiveAmount ? payBalance !== undefined : undefined;
  const invalidateRecipientCalldata = () => {
    recipientRequestIdRef.current += 1;
    readinessPrecheckKeyRef.current = '';
    setReadinessPrecheckReadyKey('');
    setFinalQuote(undefined);
  };
  const recipientControlsDisabled = isSubmitAttemptLoading(submitAttempt.state.phase);
  const approvalModeControlsDisabled = isSubmitAttemptLoading(submitAttempt.state.phase);

  const { submit, preload: preloadSubmit } = useSwapSubmit({
    activeSwapMode,
    approvalMode,
    batchGasSavingEnabled: atomicApprovalBatchEligible,
    atomicBatchSupported: batchSettings.gasSavingSupported,
    onchainRecipient: effectiveRecipient,
    onchainRecipientRequired: expertRecipientActive,
    balanceReady,
    allowanceReady: allowanceReadinessActive ? swapAllowanceReady : undefined,
    // 已有足额授权的普通/内盘交易不依赖钱包批量能力探测；否则钱包能力 RPC
    // 一旦迟迟不返回，会把本可直接 estimateGas 的卖出交易拖到 15 秒超时。
    capabilityReady: submitCapabilityReady,
    gasPriceReady: onchainGasPriceReadinessActive
      ? allowanceBatchPath || gasSettings.gasPriceReady
      : undefined,
    gasPriceBlocked: gasSettings.gasPriceBlocked,
    chainId,
    currentQuoteKey,
    executablePreviewKey,
    defaultGasPriceWei: gasSettings.defaultGasPriceWei,
    gasPriceWei: gasSettings.gasPriceWei,
    editedSide,
    finalQuote,
    hasActiveAmount,
    payBalance,
    currentHandlerTaxDetails: handlerTaxDetails,
    isPreviewFresh,
    payAmount,
    preview,
    quoteBlockingMessage,
    quoteResult,
    receiveAmount,
    selectedGasSpeed: gasSettings.selectedGasSpeed,
    slippageBps: effectiveSlippageBps,
    quoteSlippageBps: quoteRequestSlippageBps,
    accountProtectionRequired,
    accountProtectionReady,
    accountProtectionIdentity: activeDynamicSlippageRequest?.identity,
    accountProtectionSource: effectiveSlippage.source,
    latestAccountAwareOutputIdentityRef: latestDynamicSlippageIdentityRef,
    autoSlippageActive,
    exactOutTaxBps,
    internalIntent: internalQuoteIntent,
    internalAggregatorIntent,
    internalIntentKey,
    selectionPoolKinds,
    taxKey: selectionTaxTokens.length && (autoSlippageEnabled || editedSide === 'receive')
      ? selectionTaxRoutesKey
      : undefined,
    status,
    tokenIn,
    tokenOut,
    tokenOutRiskSeverity: tokenOutRisk?.severity,
    wallet,
    latestSwapAsyncContextRef,
    clearQuoteBlockingMessage,
    requestExecutableQuoteRefresh,
    triggerBalanceRefresh: () => setBalanceRefreshKey((key) => key + 1),
    connectWallet: props.connectWallet,
    onTradeRecorded: props.onTradeRecorded,
    onWalletChange: props.onWalletChange,
    triggerPostTxRefresh,
    setCurrentQuoteKey,
    setEditedSide,
    setError: setActionError,
    setEstimatedQuoteActive,
    setExecutablePreviewKey,
    setFinalQuote,
    setInternalModeKind,
    setLastInternalQuoteResult,
    setPayAmount,
    setPreview,
    setPreviewKey,
    setQuoteRate,
    setQuoteResult,
    setReceiveAmount,
    setStatus,
  }, submitAttempt);

  const submitPreloadReady = Boolean(
    wallet
    && hasActiveAmount
    && isPreviewFresh
    && quoteResult
    && currentQuoteKey
    && executablePreviewKey === currentQuoteKey,
  );

  useEffect(() => {
    if (!submitPreloadReady) return;
    void preloadSubmit().catch(() => undefined);
  }, [preloadSubmit, submitPreloadReady]);

  useEffect(() => {
    if (settingsOpen && wallet) void gasSettings.refreshDefaultGasPrice();
  }, [gasSettings.refreshDefaultGasPrice, settingsOpen, wallet]);

  function resetQuoteAfterTokenChange() {
    // Preact 可能在本次事件状态批处理提交前先完成旧报价 Promise；同步失效旧上下文，禁止迟到结果回填新币对。
    latestSwapAsyncContextRef.current = buildSwapAsyncContext({
      quoteKey: '',
      tokenIn: undefined,
      tokenOut: undefined,
      account: wallet?.account,
    });
    clearQuoteBlockingMessage();
    setPreview(undefined);
    setQuoteResult(undefined);
    setLastInternalQuoteResult(undefined);
    setInternalModeKind(undefined);
    setPreviewKey('');
    setExecutablePreviewKey('');
    setCurrentQuoteKey('');
    setQuoteRate(undefined);
    setEstimatedQuoteActive(false);
    setFinalQuote(undefined);
    setError('');
    if (editedSide === 'pay') setReceiveAmount('');
    else setPayAmount('');
  }

  const toggleRanking = () => {
    const next = !rankingVisible;
    writeTokenRankingVisibility(next);
    setRankingVisible(next);
    if (next) setRankingRetry((revision) => revision + 1);
  };

  const preloadTokenSelector = () => {
    const startedAt = __DEV_EVENT_LOG__ ? performance.now() : 0;
    if (__DEV_EVENT_LOG__) {
      void import('../quote/swap-quote-timing').then((timing) => {
        timing.recordSwapQuoteTiming('token-selector:intent', {
          contextKey: timing.buildSwapQuoteTimingContextKey({
            chainId,
            tokenIn: tokenIn?.address,
            tokenOut: tokenOut?.address,
            quoteSide: toSourceQuoteSide(quoteSideFromEditedSide(editedSide)),
          }),
        });
      });
    }
    if (!unifiedRuntime) void preloadRouteFiRouteDiscovery().catch(() => undefined);
    if (tokenSelectorRuntimePreloadPromise) return;
    const runtimePromises: Promise<unknown>[] = [
      loadTokenSelector(),
      loadSwapTokenListRuntime(),
      preloadSelectionOrchestratorRuntime(chainId),
    ];
    tokenSelectorRuntimePreloadPromise = Promise.all(runtimePromises).then(() => {
      if (__DEV_EVENT_LOG__) {
        void import('../quote/swap-quote-timing').then((timing) => {
          timing.recordSwapQuoteTiming('quote-runtime:ready', {
            contextKey: timing.buildSwapQuoteTimingContextKey({
              chainId,
              tokenIn: tokenIn?.address,
              tokenOut: tokenOut?.address,
              quoteSide: toSourceQuoteSide(quoteSideFromEditedSide(editedSide)),
            }),
            durationMs: performance.now() - startedAt,
          });
        });
      }
    }).catch((error) => {
      tokenSelectorRuntimePreloadPromise = undefined;
      throw error;
    });
    void tokenSelectorRuntimePreloadPromise.catch(() => undefined);
  };

  const buyRankingToken = async (item: ActiveStaticTokenRankingItem) => {
    const { resolveEvmRankingPurchasePair } = await import('../core/ranking-purchase');
    const pair = resolveEvmRankingPurchasePair({
      chainId,
      address: item.address,
      tokens,
      currentTokenIn: tokenIn,
      currentTokenOut: tokenOut,
    });
    if (!pair) {
      setError(t('This ranked token is unavailable on the current network.'));
      return;
    }
    tokenSelectionTouchedRef.current = true;
    resetQuoteAfterTokenChange();
    setTokenIn(pair.tokenIn);
    setTokenOut(pair.tokenOut);
    setPayAmount('');
    setReceiveAmount('');
    setEditedSide('pay');
    clearAmountsAfterSelectionRef.current = true;
    requestInteractiveSelectionWarmup();
    const scrollToSwap = () => swapAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(scrollToSwap);
    else window.setTimeout(scrollToSwap, 0);
  };

  const selectToken = (token: Token, selectedBalance?: string) => {
    const side = selectorSide;
    nativeMaxRequestRef.current += 1;
    nativeMaxSnapshotRef.current = '';
    tokenSelectionTouchedRef.current = true;
    const selection = side && internalTokenSelectionResolver
      ? internalTokenSelectionResolver({
          chainId,
          activeSwapMode,
          initState: currentInternalInitState,
          side,
          selectedToken: token,
          tokenIn,
          tokenOut,
          availableTokens: tokens,
          editedSide,
          payAmount,
          receiveAmount,
        })
      : undefined;
    const effectiveToken = selection?.effectiveToken ?? token;
    const unchangedInternalSelection = selection
      && !selection.pairChanged
      && (
        !selection.preference
        || selection.preference === currentInternalInitState?.settlementPreference
      );
    if (unchangedInternalSelection) {
      setTokenDialogState(null);
      return;
    }
    if (selection?.preference && currentInternalInitState?.sessionKey) {
      setInternalSettlementPreferenceState({
        sessionKey: currentInternalInitState.sessionKey,
        preference: selection.preference,
      });
    } else if (selection?.clearPreference) {
      setInternalSettlementPreferenceState(undefined);
      setActiveInternalMatch(undefined);
      setInternalModeInitState(undefined);
    }
    resetQuoteAfterTokenChange();
    if (wallet && selectedBalance !== undefined && sameTokenAddress(effectiveToken.address, token.address)) {
      const selectedBalanceKey = `${wallet.account.toLowerCase()}:${balanceTokenKey(effectiveToken)}`;
      setBalancesByToken((current) => ({ ...current, [selectedBalanceKey]: selectedBalance }));
    }
    if (selection) {
      const { nextPair } = selection;
      setTokenIn(nextPair.first);
      setTokenOut(nextPair.second);
      if (selection.clearAmounts) {
        clearAmountsAfterSelectionRef.current = true;
        setPayAmount('');
        setReceiveAmount('');
        setEditedSide('pay');
      } else if (selection.nextPayAmount !== undefined) {
        setPayAmount(selection.nextPayAmount);
      } else if (selection.nextReceiveAmount !== undefined) {
        setReceiveAmount(selection.nextReceiveAmount);
      }
    }
    setTokenDialogState(null);
    requestInteractiveSelectionWarmup();
  };

  const importToken = (token: Token) => {
    const result = saveCustomToken(token);
    if (result.ok) {
      setTokens(buildTokenRegistry(chainId, tokens.filter((item) => !item.imported), result.tokens).tokens);
    }
    return result;
  };

  const refreshTokensAfterCustomChange = (nextCustomTokens: Token[]) => {
    const baseTokens = tokens.filter((token) => !token.imported);
    setTokens(buildTokenRegistry(chainId, baseTokens.length ? baseTokens : fallbackTokens(chainId), nextCustomTokens).tokens);
  };

  const removeToken = (token: Token) => {
    const result = removeCustomToken(chainId, token.address);
    if (result.ok) refreshTokensAfterCustomChange(result.tokens);
  };

  const clearTokens = () => {
    const result = clearCustomTokens(chainId);
    if (!result.ok) return;
    // 清空自定义代币后保留当前基础代币列表，避免管理动作意外回退到最小 fallback 列表。
    refreshTokensAfterCustomChange([]);
  };

  const switchTokens = () => {
    const previousTokenIn = tokenIn;
    const previousTokenOut = tokenOut;
    tokenSelectionTouchedRef.current = true;
    nativeMaxRequestRef.current += 1;
    nativeMaxSnapshotRef.current = '';
    resetQuoteAfterTokenChange();
    // 方向改变后旧 match 仍指向上一轮主币侧，必须先失效，等待 selection 以新方向重建。
    setActiveInternalMatch(undefined);
    setInternalModeInitState(undefined);
    setTokenIn(previousTokenOut);
    setTokenOut(previousTokenIn);
    setPayAmount(previousTokenOut ? limitDecimalPlaces(receiveAmount, previousTokenOut.decimals) : receiveAmount);
    setReceiveAmount(previousTokenIn ? limitDecimalPlaces(payAmount, previousTokenIn.decimals) : payAmount);
    requestInteractiveSelectionWarmup();
  };

  const quickAmount = async (percent: number) => {
    if (!payBalance || Number(payBalance) <= 0) return;
    const requestId = nativeMaxRequestRef.current + 1;
    nativeMaxRequestRef.current = requestId;
    const nativeMax = percent === 100 && tokenIn?.address.toLowerCase() === ZERO_ADDRESS;
    if (!nativeMax) {
      nativeMaxSnapshotRef.current = '';
      const next = tokenIn ? percentDecimalAmount(payBalance, tokenIn.decimals, percent) : payBalance;
      setEditedSide('pay');
      clearQuoteBlockingMessage();
      setPayAmount(next);
      applyLocalEstimate('pay', next);
      return;
    }

    const contextKey = nativeMaxContextRef.current;
    nativeMaxSnapshotRef.current = '';
    const resolved = await import('../core/native-max-amount')
      .then((runtime) => runtime.resolveNativeMaxSelection({
        balance: payBalance,
        gasPriceWei: gasSettings.gasPriceWei,
        loadGasPriceWei: gasSettings.refreshDefaultGasPrice,
        chainId,
        mode: activeSwapMode,
        tokenIn,
        tokenOut,
        quoteResult,
      }))
      .catch(() => undefined);
    if (requestId !== nativeMaxRequestRef.current || contextKey !== nativeMaxContextRef.current) {
      return;
    }
    if (!resolved || !tokenIn) {
      nativeMaxSnapshotRef.current = '';
      setError(t('Gas price is unavailable. Try again.'));
      return;
    }
    if (!resolved.amount) {
      setPayAmount('');
      applyLocalEstimate('pay', '');
      setError(t('Insufficient {{symbol}} balance for the value and gas. Try again.', { symbol: tokenIn.symbol }));
      return;
    }

    const next = resolved.amount;
    nativeMaxSnapshotRef.current = `${nativeMaxContextRef.current}:${resolved.gasPriceWei}`;
    setEditedSide('pay');
    clearQuoteBlockingMessage();
    setError('');
    setPayAmount(next);
    applyLocalEstimate('pay', next);
  };

  const applyLocalEstimate = useCallback((side: EditedSide, value: string) => {
    if (!tokenIn || !tokenOut) {
      setEstimatedQuoteActive(false);
      if (side === 'pay') setReceiveAmount('');
      else setPayAmount('');
      return;
    }
    const nativePair = getNativeWrapPair(chainId, tokenIn, tokenOut);
    if (nativePair) {
      setEstimatedQuoteActive(false);
      if (!value || Number(value) <= 0) {
        if (side === 'pay') setReceiveAmount('');
        else setPayAmount('');
        return;
      }
      if (side === 'pay') setReceiveAmount(limitDecimalPlaces(value, tokenOut.decimals));
      else setPayAmount(limitDecimalPlaces(value, tokenIn.decimals));
      setStatus('previewLoading');
      return;
    }
    if (!quoteRate) {
      setEstimatedQuoteActive(false);
      if (side === 'pay') setReceiveAmount('');
      else setPayAmount('');
      return;
    }
    try {
      const usable = isQuoteRateUsable(quoteRate, {
        chainId,
        tokenIn: tokenIn.address,
        tokenOut: tokenOut.address,
        quoteSide: side === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
      });
      if (!usable || !value || Number(value) <= 0) {
        setEstimatedQuoteActive(false);
        if (side === 'pay') setReceiveAmount('');
        else setPayAmount('');
        return;
      }
      if (side === 'pay') {
        const amountInUnits = decimalToUnits(value, tokenIn.decimals);
        const estimatedOut = estimateAmountOut(amountInUnits, quoteRate);
        const displayOut = routeFiDisplayAmount(estimatedOut, quoteRate.quoteSource, 'receive', tokenIn, tokenOut);
        setReceiveAmount(
          displayOut ? limitDecimalPlaces(unitsToDecimal(displayOut, tokenOut.decimals), tokenOut.decimals) : '',
        );
      } else {
        const amountOutUnits = decimalToUnits(value, tokenOut.decimals);
        const estimatedIn = estimateAmountIn(amountOutUnits, quoteRate);
        const displayIn = routeFiDisplayAmount(estimatedIn, quoteRate.quoteSource, 'pay', tokenIn, tokenOut);
        setPayAmount(
          displayIn ? limitDecimalPlaces(unitsToDecimal(displayIn, tokenIn.decimals), tokenIn.decimals) : '',
        );
      }
      // 本地估算只提升输入体感，最终可交易状态仍等待 RouteFi 确认报价。
      setEstimatedQuoteActive(true);
      setStatus('previewLoading');
    } catch {
      setEstimatedQuoteActive(false);
      if (side === 'pay') setReceiveAmount('');
      else setPayAmount('');
    }
  }, [chainId, quoteRate, tokenIn, tokenOut]);

  useEffect(() => {
    if (
      activeSwapMode !== 'routefi'
      || status !== 'previewLoading'
      || !currentQuoteKey
      || quoteResult
      || executablePreviewKey === currentQuoteKey
      || quoteRate?.quoteSource !== 'routefi-onchain-cache'
      || !activeAmount
      || Number(activeAmount) <= 0
    ) return;

    // 切币仍先清空旧币对数据；只有新币对持久化 Rate 完整命中时，才恢复仅展示的本地估算。
    applyLocalEstimate(editedSide, activeAmount);
  }, [
    activeAmount,
    activeSwapMode,
    applyLocalEstimate,
    currentQuoteKey,
    editedSide,
    executablePreviewKey,
    quoteRate,
    quoteResult,
    status,
  ]);

  return (
    <>
      {OnchainSubmitTrackingEffectHost && wallet ? (
        <OnchainSubmitTrackingEffectHost
          enabled={tokenListRevalidateReady}
          wallet={wallet}
          onTradeRecorded={props.onTradeRecorded}
          triggerPostTxRefresh={triggerPostTxRefresh}
        />
      ) : null}
      {RouteFiRouteDiscoveryEffectHost ? (
        <RouteFiRouteDiscoveryEffectHost
          enabled
          activeSwapMode={activeSwapMode}
          currentQuoteKey={currentQuoteKey}
          pollingQuoteContext={pollingQuoteContext}
          quotePollingSubmitting={quotePollingSubmitting}
          onRouteChanged={requestExecutableQuoteRefresh}
        />
      ) : null}
      {HandlerTaxEffectHost ? (
        <HandlerTaxEffectHost
          activeSwapMode={activeSwapMode}
          chainId={chainId}
          quoteSide={editedSide === 'pay' ? 'exactIn' : 'exactOut'}
          currentQuoteKey={currentQuoteKey}
          handlerTaxRunKeyRef={handlerTaxRunKeyRef}
          hasActiveAmount={hasActiveAmount}
          isPreviewFresh={isPreviewFresh}
          quoteResult={quoteResult}
          selectionTaxRoutesByToken={selectionTaxRoutesByToken}
          selectionTaxRoutesKey={selectionTaxRoutesKey}
          selectionTaxRoutesReadyKey={selectionTaxRoutesReadyKey}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          wallet={wallet}
          setHandlerTaxDetails={setHandlerTaxDetails}
          setHandlerTaxLoading={setHandlerTaxLoading}
        />
      ) : null}
      {SwapAllowanceLifecycleHost ? (
        <SwapAllowanceLifecycleHost
          context={allowanceContext}
          enabled={hasActiveAmount && Boolean(wallet)}
          gasSavingEnabled={batchSettings.gasSavingEnabled}
          wallet={wallet}
          accountOutput={{
            scopeKey: accountAwareOutputScopeKey,
            freshnessRevision: accountAwareOutputFreshnessRevision,
            state: accountAwareOutputState,
            enabled: autoSlippageEnabled && !isUnifiedV7RawQuote(quoteResult?.raw),
            chainId,
            walletChainId: wallet?.chainId,
            account: wallet?.account,
            recipient: effectiveRecipient,
            editedSide,
            currentQuoteKey,
            executablePreviewKey,
            quote: quoteResult,
            inputToken: tokenIn,
            outputToken: tokenOut,
            balanceReady: payBalance !== undefined,
            balanceSufficient: !hasInsufficientSwapBalance(payAmount, payBalance),
            allowanceSnapshot,
          }}
          onAccountOutput={setAccountAwareOutputDerived}
          onSnapshot={(snapshot) => {
            setAllowanceSnapshot(snapshot);
            if (snapshot.status !== 'ready') {
              setReadinessPrecheckReadyKey('');
              setFinalQuote(undefined);
              return;
            }
            setAllowanceSnapshotRevision(snapshot.revision);
            setReadinessPrecheckReadyKey(allowanceReadinessKey);
          }}
          onExplicitInvalidation={() => {
            setAllowanceSnapshot(undefined);
            readinessPrecheckKeyRef.current = '';
            setReadinessPrecheckReadyKey('');
            setFinalQuote(undefined);
          }}
          onTradeRecorded={props.onTradeRecorded}
        />
      ) : null}
      {UnifiedDynamicSlippageHost && unifiedDynamicRuntimeActive ? (
        <UnifiedDynamicSlippageHost
          context={allowanceContext}
          scopeKey={unifiedDynamicSlippageScopeKey}
          state={unifiedDynamicSlippageState}
          enabled={autoSlippageEnabled}
          chainId={chainId}
          walletChainId={wallet?.chainId}
          account={wallet?.account}
          recipient={effectiveRecipient}
          editedSide={editedSide}
          currentQuoteKey={currentQuoteKey}
          executablePreviewKey={executablePreviewKey}
          quote={quoteResult}
          inputToken={tokenIn}
          outputToken={tokenOut}
          balanceReady={payBalance !== undefined}
          balanceSufficient={!hasInsufficientSwapBalance(payAmount, payBalance)}
          allowanceSnapshot={allowanceSnapshot}
          onOutput={setUnifiedDynamicSlippageDerived}
        />
      ) : null}
      {InternalModeInitEffectHost ? (
        <InternalModeInitEffectHost
          activeInternalMatch={activeInternalMatch}
          activeSwapMode={activeSwapMode}
          chainId={chainId}
          quoteSide={editedSide === 'pay' ? 'exactIn' : 'exactOut'}
          internalModeInitKey={internalModeInitKey}
          owner={wallet?.account}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          tokens={tokens}
          settlementPreferenceState={internalSettlementPreferenceState}
          activeAmountRef={activeAmountRef}
          swapRefreshHandleRef={swapRefreshHandleRef}
          resetQuoteAfterTokenChange={resetQuoteAfterTokenChange}
          setActiveInternalMatch={setActiveInternalMatch}
          setInternalModeInitState={setInternalModeInitState}
          setSettlementPreferenceState={setInternalSettlementPreferenceState}
          setQuoteBlockingMessage={setQuoteBlockingMessage}
          setStatus={setStatus}
          setTokenIn={setTokenIn}
          setTokenOut={setTokenOut}
          setTokens={setTokens}
          routeDiscovery={{
            enabled: !unifiedRuntime,
            currentQuoteKey,
            match: currentInternalInitState?.match,
            pollingQuoteContext,
            quotePollingSubmitting,
            onRouteChanged: requestExecutableQuoteRefresh,
          }}
        />
      ) : null}
      <section
        class={`swap-layout${rankingVisible ? ' has-token-ranking' : ''}`}
        data-first-screen-state="swap-core-ready"
        data-swap-mode={activeSwapMode}
        data-swap-status={status}
        data-selection-ready={tokenSelectionReady ? 'true' : 'false'}
        data-quote-current={quoteContextCurrent ? 'true' : 'false'}
        data-quote-source={quoteResult?.sourceId ?? ''}
      >
        <div class="swap-main-column">
          {SwapBanner
            ? (
              <SwapBanner
                loading={bannerLoading}
                banners={activeBanners}
                error={bannerError}
                onRetry={() => setBannerRetry((current) => current + 1)}
                onSettled={handlePrimaryStaticContentReady}
              />
            )
            : <SwapBannerPlaceholder />}
          <div class="swap-card-slot" ref={swapAnchorRef}>
            <SwapPanel
          chainId={chainId}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          payAmount={payAmount}
          receiveAmount={receiveAmount}
          payBalance={payBalance}
          receiveBalance={receiveBalance}
          payBalanceAction={walletWatchAsset.actionFor(tokenIn)}
          receiveBalanceAction={walletWatchAsset.actionFor(tokenOut)}
          walletConnected={wallet ? (wallet.chainId === chainId || 0) : false}
          payLoading={(quoteDisplay.showInputSpinner || quotePollingActive) && editedSide === 'receive'}
          receiveLoading={(quoteDisplay.showInputSpinner || quotePollingActive) && editedSide === 'pay'}
          receiveReadonly={receiveInputReadonly}
          submitText={submitText}
          preserveSubmitTextOnWarning={Boolean(manualFallbackSubmitText)}
          submitWarning={(
            +(effectiveSlippageBps > SWAP_WARNING_SLIPPAGE_BPS)
            + (+isHighPriceImpact(valuation?.estimatedImpactBps) * 2)
          ) as SwapCtaWarningReason}
          quoteAction={quoteAction}
          recipientReady={expertRecipientActive ? Boolean(effectiveRecipient) : undefined}
          recipientField={expertRecipientActive && RecipientField ? (
            <RecipientField
              walletAddress={wallet?.account}
              disabled={recipientControlsDisabled}
              onRecipientChange={(address) => {
                setRecipientAddress(address);
                invalidateRecipientCalldata();
              }}
            />
          ) : undefined}
          submitAttemptPhase={submitAttempt.state.phase}
          submitIntent={submitAttempt.state.phase === 'idle' ? undefined : submitAttempt.state.intent}
          approvalState={approvalState}
          allowanceFlowEnabled={!nativeWrapSelection}
          gasSavingEnabled={atomicApprovalBatchEligible}
          error={quoteBlockingMessage
            ? ''
            : error || (import.meta.env.DEV && quoteContextCurrent ? quoteResult?.developmentDiagnostic : '')}
          quoteBlockingMessage={quoteBlockingMessage}
          balanceReady={balanceReady}
          protectionBlockedMessage={accountProtectionBlockedMessage}
          allowanceReady={allowanceReadinessActive ? swapAllowanceReady : undefined}
          capabilityReady={submitCapabilityReady}
          gasPriceReady={onchainGasPriceReadinessActive
            ? allowanceBatchPath || gasSettings.gasPriceReady
            : undefined}
          valuation={valuation}
          tokenInRisk={riskDetectionEnabled ? tokenInRisk : undefined}
          tokenOutRisk={riskDetectionEnabled ? tokenOutRisk : undefined}
          tokenInRiskLoading={riskDetectionEnabled ? tokenInRiskLoading : undefined}
          tokenOutRiskLoading={riskDetectionEnabled ? tokenOutRiskLoading : undefined}
          onOpenChart={klineEnabled ? () => setChartOpen(true) : undefined}
          rankingVisible={rankingVisible}
          onToggleRanking={toggleRanking}
          onOpenHistory={props.onOpenHistory}
          onOpenRisk={riskDetectionEnabled ? (side) => setRiskDialogSide(side) : undefined}
          onPayAmount={(value) => {
            nativeMaxRequestRef.current += 1;
            nativeMaxSnapshotRef.current = '';
            setEditedSide('pay');
            clearQuoteBlockingMessage();
            const next = tokenIn ? limitDecimalPlaces(value, tokenIn.decimals) : value;
            if (__DEV_EVENT_LOG__) {
              void import('../quote/swap-quote-timing').then((timing) => {
                timing.recordSwapQuoteTiming('amount:intent', {
                  contextKey: timing.buildSwapQuoteTimingContextKey({
                    chainId,
                    tokenIn: tokenIn?.address,
                    tokenOut: tokenOut?.address,
                    quoteSide: 'exactIn',
                  }),
                  priority: 'user',
                  amountKey: `exactIn:${next}`,
                });
              });
            }
            setPayAmount(next);
            applyLocalEstimate('pay', next);
          }}
          onReceiveAmount={(value) => {
            if (receiveInputReadonly) return;
            nativeMaxRequestRef.current += 1;
            nativeMaxSnapshotRef.current = '';
            setEditedSide('receive');
            clearQuoteBlockingMessage();
            const next = tokenOut ? limitDecimalPlaces(value, tokenOut.decimals) : value;
            if (__DEV_EVENT_LOG__) {
              void import('../quote/swap-quote-timing').then((timing) => {
                timing.recordSwapQuoteTiming('amount:intent', {
                  contextKey: timing.buildSwapQuoteTimingContextKey({
                    chainId,
                    tokenIn: tokenIn?.address,
                    tokenOut: tokenOut?.address,
                    quoteSide: 'exactOut',
                  }),
                  priority: 'user',
                  amountKey: `exactOut:${next}`,
                });
              });
            }
            setReceiveAmount(next);
            applyLocalEstimate('receive', next);
          }}
          onSelectPayToken={() => setTokenDialogState({ mode: 'select', side: 'pay' })}
          onSelectReceiveToken={() => setTokenDialogState({ mode: 'select', side: 'receive' })}
          onAmountIntent={preloadAmountInputRuntime}
          onTokenSelectorIntent={preloadTokenSelector}
          onSwitchTokens={switchTokens}
          onSettings={() => setSettingsOpen(true)}
          onQuickAmount={quickAmount}
          onSubmit={() => void submit('swap')}
          onResetApproval={() => void submit('resetApproval')}
          onApprove={() => void submit('approve')}
          showDetails={hasActiveAmount}
          details={
            QuoteDetails ? (
              <QuoteDetails
                preview={hasActiveAmount ? preview : undefined}
                tokenIn={tokenIn}
                tokenOut={tokenOut}
                tokens={tokens}
                chainId={chainId}
                prices={prices}
                quoteResult={displayQuoteResult}
                priceRefreshKey={priceRefreshKey}
                slippageBps={effectiveSlippageBps}
                slippageAuto={autoSlippageEnabled && !autoSlippageFailed}
                slippageAutoFailed={autoSlippageFailed}
                onchainState={isStandardOnchainSwapMode(activeSwapMode)
                  ? [
                      editedSide === 'pay',
                      status === 'previewLoading',
                      legacyAutoSlippageState,
                      dynamicSlippageResolution,
                      wallet?.account,
                      tokenInRisk,
                      tokenOutRisk,
                    ]
                  : undefined}
                internalDetails={displayQuoteResult?.internalDetails}
                taxDetails={handlerTaxDetails}
                taxLoading={handlerTaxLoading}
                onEditSlippage={() => setSettingsOpen(true)}
                onOpenRouteDetails={routeDetailsRoute ? () => setRouteDetailsOpen(true) : undefined}
              />
            ) : null
          }
            />
          </div>
        </div>
        {rankingVisible && TokenRankingPanel ? (
          <TokenRankingPanel
            items={rankingItems}
            locale={props.locale ?? 'en-US'}
            loading={rankingLoading}
            error={rankingError}
            onRetry={() => setRankingRetry((current) => current + 1)}
            onBuy={buyRankingToken}
          />
        ) : null}
      </section>
      <TokenDialogShell
        open={tokenDialogState !== null}
        mode={manageOpen ? 'manage' : 'select'}
        title={selectorSide === 'pay' ? t('Select pay token') : t('Select receive token')}
        loading={manageOpen ? !ManageTokensDialog : !TokenSelector}
        managedTokenCount={customTokens.length}
        onClose={() => setTokenDialogState(null)}
        onManage={selectorSide ? () => setTokenDialogState({ mode: 'manage', returnSide: selectorSide }) : undefined}
        onBack={manageReturnSide ? () => setTokenDialogState({ mode: 'select', side: manageReturnSide }) : undefined}
        onClear={clearTokens}
      >
        {selectorSide && TokenSelector ? (
          <TokenSelector
            embedded
            title={selectorSide === 'pay' ? t('Select pay token') : t('Select receive token')}
            open
            chainId={chainId}
            walletAccount={wallet?.account}
            selectedToken={selectorSide === 'pay' ? tokenIn : tokenOut}
            tokens={tokens}
            pairTokens={internalModePairTokens}
            onClose={() => setTokenDialogState(null)}
            onSelect={selectToken}
            onImportToken={importToken}
            onManage={() => setTokenDialogState({ mode: 'manage', returnSide: selectorSide })}
          />
        ) : null}
        {manageOpen && ManageTokensDialog ? (
          <ManageTokensDialog
            embedded
            open
            tokens={customTokens}
            onClose={() => setTokenDialogState(null)}
            onBack={manageReturnSide ? () => setTokenDialogState({ mode: 'select', side: manageReturnSide }) : undefined}
            onRemove={removeToken}
            onClear={clearTokens}
          />
        ) : null}
      </TokenDialogShell>
      {SwapSettingsDialog ? (
        <SwapSettingsDialog
          open={settingsOpen}
          themeMode={props.themeMode ?? 'light'}
          slippageBps={effectiveSlippageBps}
          autoSlippageEnabled={autoSlippageEnabled}
          autoSlippageActive={autoSlippageActive}
          gasOptions={gasSettings.gasOptions}
          selectedGasSpeed={gasSettings.selectedGasSpeed}
          gasLoading={gasSettings.gasLoading}
          gasSavingEnabled={batchSettings.gasSavingEnabled}
          gasSavingDisabled={batchSettings.gasSavingDisabled || isSubmitAttemptLoading(submitAttempt.state.phase)}
          gasSavingUnsupported={batchSettings.gasSavingDisabled && !batchSettings.gasSavingChecking}
          expertModeEnabled={expertModeEnabled && !isInternalSwapMode(activeSwapMode)}
          expertModeDisabled={recipientControlsDisabled || isInternalSwapMode(activeSwapMode)}
          preciseApprovalEnabled={approvalMode === 'exact'}
          preciseApprovalDisabled={approvalModeControlsDisabled}
          approvalManagementDisabled={!wallet}
          onClose={() => setSettingsOpen(false)}
          onThemeChange={props.onThemeChange ?? (() => undefined)}
          onSlippage={updateManualSlippageBps}
          onAutoSlippageChange={updateAutoSlippageEnabled}
          onGasSpeedChange={(key) => {
            gasSettings.onGasSpeedChange(key);
            if (!nativeMaxSnapshotRef.current) return;
            nativeMaxSnapshotRef.current = '';
            nativeMaxRequestRef.current += 1;
            setPayAmount('');
            applyLocalEstimate('pay', '');
          }}
          onGasSavingChange={batchSettings.onGasSavingChange}
          onExpertModeChange={(enabled) => {
            setExpertModeEnabled(enabled);
            if (!enabled) setRecipientAddress(undefined);
            void import('./expert-mode').then(({ storeExpertModeEnabled }) => storeExpertModeEnabled(enabled));
            invalidateRecipientCalldata();
          }}
          onPreciseApprovalChange={(enabled) => {
            const nextMode: SwapApprovalMode = enabled ? 'exact' : 'unlimited';
            if (nextMode === approvalMode) return;
            setApprovalMode(nextMode);
            writeSwapApprovalMode(nextMode);
            readinessPrecheckKeyRef.current = '';
            setReadinessPrecheckReadyKey('');
            resetAmountsAfterApprovalModeChange();
          }}
          onOpenApprovalManagement={() => {
            if (!wallet) return;
            setSettingsOpen(false);
            setApprovalManagementOpen(true);
          }}
        />
      ) : null}
      {ApprovalManagementDialog && wallet ? (
        <ApprovalManagementDialog
          open={approvalManagementOpen}
          chainId={chainId}
          wallet={wallet}
          gasOverrides={gasSettings.gasPriceWei ? { gasPrice: gasSettings.gasPriceWei } : undefined}
          onClose={() => setApprovalManagementOpen(false)}
          onBack={() => {
            setApprovalManagementOpen(false);
            setSettingsOpen(true);
          }}
          onTradeRecorded={props.onTradeRecorded}
        />
      ) : null}
      {SwapChartDialog ? (
        <SwapChartDialog
          open={chartOpen}
          chainId={chainId}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          onClose={() => setChartOpen(false)}
        />
      ) : null}
      {TokenRiskDialog ? (
        <TokenRiskDialog
          open={Boolean(riskDialogSide)}
          token={riskDialogSide === 'in' ? tokenIn : tokenOut}
          risk={riskDialogSide === 'in' ? tokenInRisk : tokenOutRisk}
          loading={riskDialogSide === 'in' ? tokenInRiskLoading : tokenOutRiskLoading}
          onClose={() => setRiskDialogSide(undefined)}
        />
      ) : null}
      {OnchainAdvancedRouteDialog && routeDetailsRoute ? (
        <OnchainAdvancedRouteDialog
          open={routeDetailsOpen}
          chainId={chainId}
          route={routeDetailsRoute}
          tokens={tokens}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          onClose={() => setRouteDetailsOpen(false)}
        />
      ) : null}
    </>
  );
}
