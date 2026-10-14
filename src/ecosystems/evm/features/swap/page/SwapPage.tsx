import { TokenRankingLoading } from '../../../../../shared/token-ranking/TokenRankingLoading';
import { readSwapSharePair, swapNetworkFromPath } from '../../../../../app/swap-share-url';
import { useSwapShareNavigation } from '../../../../../app/use-swap-share-navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type StateUpdater } from 'preact/hooks';
import { decimalToUnits, limitDecimalPlaces, percentDecimalAmount, unitsToDecimal } from '../../../../../shared/amount';
import { SwapBannerPlaceholder } from '../../../../../shared/components/swap/SwapBannerPlaceholder';
import { TokenDialogShell } from '../../../../../shared/components/swap/TokenDialogShell';
import { useFirstScreenIdleReady } from '../../../../../shared/hooks/use-first-screen-idle-ready';
import { useSwapDialog } from '../../../../../shared/hooks/use-swap-dialog';
import { useLazyComponent, useLazyComponentResource } from '../../../../../shared/hooks/useLazyComponent';
import { t } from '../../../../../shared/i18n';
import type { RefreshTaskHandle } from '../../../../../shared/scheduler/global-refresh-scheduler';
import { clampSlippageBps, getStoredSlippageBps, storeSlippageBps } from '../../../../../shared/settings/slippage';
import type { ActiveStaticTokenRankingItem } from '../../../../../shared/static-data';
import { readTokenRankingVisibility, writeTokenRankingVisibility } from '../../../../../shared/token-ranking/visibility';
import { getLoadedEvmCoreProfile } from '../../../config/chain-feature-profiles';
import { getChain, ZERO_ADDRESS } from '../../../config/chains';
import { getSwapRefreshIntervalMs } from '../../../config/quote-lifetime';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import type {
  HandlerPoolKind,
  HandlerPreparedTaxRoutes,
  HandlerTaxReverseRouteCache,
} from '../../../domains/handler/handler-types';
import { getCachedPrices } from '../../../domains/market/price-cache';
import { isHighPriceImpact } from '../../../domains/market/price-impact';
import { calculateUsdValuation } from '../../../domains/market/usd-valuation';
import { useSwapTaxCache } from './use-swap-tax-cache';
import { type InternalPoolKind, type InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import { estimateAmountIn, estimateAmountOut, isQuoteRateUsable } from '../../../domains/quotes/quote-estimate';
import type { GoPlusClient } from '../../../domains/risk/goplus';
import type { HoneypotClient } from '../../../domains/risk/honeypot';
import { useMarketTaxes } from './use-market-taxes';
import { matchesMarketContext, selectMarketDetails, type MarketDetailsSnapshot } from '../../../domains/trading/market-details';
import type { Address, Token } from '../../../domains/trading/types';
import { clearCustomTokens, getCustomTokens, removeCustomToken, saveCustomToken } from '../../../domains/tokens/custom-tokens';
import { buildTokenRegistry } from '../../../domains/tokens/token-registry';
import { getNativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import type { SwapAllowanceSnapshot } from '../../../domains/wallet/swap-allowance-model';
import { readSwapApprovalMode, writeSwapApprovalMode, type SwapApprovalMode } from '../../../domains/wallet/swap-approval-mode';
import { useBatchSettings } from '../../../domains/wallet/use-batch-settings';
import { useGasSpeedSettings } from '../../../domains/wallet/use-gas-speed-settings';
import { useWalletWatchAsset } from '../../../domains/wallet/use-wallet-watch-asset';
import { buildTokenPricePollingCacheKey } from '../../../hooks/useTokenPricePolling';
import { buildHandlerPriceCacheKey } from '../../../domains/handler/handler-price-cache-key';
import { buildHandlerPriceContextKey } from '../../../domains/handler/handler-price-context';
import { selectionPolicyForMode } from '../modes/standard-mode-policy';
import { SwapPanel } from '../components/SwapPanel';
import {
  isStandardOnchainSwapEnabled,
  quoteSideFromEditedSide,
  resolveOnchainQuoteFeeModePolicy,
  type EditedSide,
} from '../core/quote-mode';
import { hasUnresolvedStoredTokenSelection, resolveStoredTokenSelection, storeTokenSelection } from '../core/token-selection';
import { isStandardOnchainSwapMode, isUnifiedOnchainSwapMode, standardSwapModeForChain } from '../orchestration/local-selection';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { getCachedPreviewExpiresAt } from '../quote/quote-cache';
import { deriveQuoteDisplayState, isCurrentQuoteAmount, selectDisplayQuoteResult } from '../quote/quote-display';
import { type QuoteInputBurstState } from '../quote/quote-request-policy';
import { hasInsufficientSwapBalance, type SwapCtaWarningReason } from '../tx/swap-action-model';
import { deriveQuoteActionSnapshot } from '../tx/swap-quote-action-snapshot';
import type { SwapStatus } from '../tx/swap-status';
import { isSubmitAttemptLoading } from '../tx/swap-submit-attempt';
import {
  AUTO_SLIPPAGE_EXTRA_BPS,
  formatSlippagePercentFromBps,
  getStoredAutoSlippageEnabled,
  resolveAutoSlippageState,
  resolveEffectiveSlippage,
  storeAutoSlippageEnabled,
  SWAP_WARNING_SLIPPAGE_BPS,
} from './auto-slippage';
import { sameTokenAddress } from './swap-address-helpers';
import { resolveSwapAllowanceContext, resolveSwapAllowanceReadinessKey } from './swap-allowance-readiness';
import { buildSwapAsyncContext } from './swap-async-context';
import { hasPositiveDisplayAmount, routeFiDisplayAmount, safeDecimalToUnits } from './swap-display-helpers';
import { buildInternalModeInitKey, isInternalReceiveInputReadonly, isInternalSwapMode } from './swap-internal-mode-state';
import { nativeWrapSubmitText } from './swap-native-wrap-helpers';
import {
  getInternalTokenSelectionResolver,
  loadAllowancePreloadRuntime,
  loadApprovalManagementDialog,
  loadHandlerTaxEffectHost,
  loadInternalModeInitEffectHost,
  loadMarketDetailsEffectHost,
  loadSelectionOrchestratorEffectHost,
  loadManageTokensDialog,
  loadOnchainAdvancedRouteDialog,
  loadOnchainSubmitTrackingEffectHost,
  loadQuoteDetails,
  loadRecipientField,
  loadRouteFiRouteDiscoveryEffectHost,
  loadSwapAllowanceLifecycleHost,
  loadSwapChartDialog,
  loadSwapSettingsDialog,
  loadSwapTokenListRuntime,
  loadTokenBalancePrefetchRuntime,
  loadTokenRiskDialog,
  loadTokenSelector,
  preloadRouteFiRouteDiscovery,
} from './swap-page-lazy-features';
import type {
  InternalModeInitState,
  InternalSettlementPreferenceState,
  SwapAsyncContext,
  SwapPageProps,
} from './swap-page-types';
import { shouldPauseQuotePolling, toSourceQuoteSide } from './swap-quote-status-helpers';
import { fallbackTokens, includeSharedTokens, initialTokenList, refreshTokenFromList } from './swap-selection-helpers';
import { resolveSwapSubmitCapabilityReady } from './swap-submit-capability';
import {
  buildKnownHandlerPoolKinds,
  isPricePoolKindsReadyForSwap,
  uniqueHandlerTaxTokens,
  uniqueNonCommonHandlerTokens,
} from './swap-tax-token-helpers';
import { usePostTxRefresh } from './use-post-tx-refresh';
import { useQuoteCriticalWindow } from './use-quote-critical-window';
import { preloadSelectionOrchestratorRuntime } from './selection-runtime-loader';
import type { SelectionOrchestratorEffectInput } from './use-selection-orchestrator-effect';
import { useSwapAmounts } from './use-swap-amounts';
import { useSwapApprovalUiState } from './use-swap-approval-ui-state';
import { useSwapQuoteRequest } from './use-swap-quote-request';
import { useTradeMode } from '../modes/use-trade-mode';
import { useTradeProtection } from '../modes/use-trade-protection';
import { useSwapQuoteState } from './use-swap-quote-state';
import { preloadSwapRefreshRuntime, useSwapRefreshEffect } from './use-swap-refresh-effect';
import { loadSwapBanner, loadTokenRankingPanel, useSwapStaticContent } from './use-swap-static-content';
import { useSwapSubmit } from './use-swap-submit';
import { useSwapSubmitAttempt } from './use-swap-submit-attempt';
import { useTokenRisk } from './use-token-risk';
let tokenSelectorRuntimePreloadPromise: Promise<void> | undefined;

function balanceTokenKey(token: Token): string {
  return `${token.chainId}:${token.address.toLowerCase()}`;
}

export function SwapPage(props: SwapPageProps) {
  const { chainId, wallet } = props;
  const unifiedRuntime = isUnifiedSwapRuntime(chainId);
  const walletWatchAsset = useWalletWatchAsset({ chainId, wallet });
  const coreCapabilities = getLoadedEvmCoreProfile(chainId)?.capabilities;
  const riskDetectionEnabled = coreCapabilities?.riskDetection !== false;
  const klineEnabled = coreCapabilities?.kline !== false;
  const [rankingVisible, setRankingVisible] = useState(readTokenRankingVisibility);
  const swapAnchorRef = useRef<HTMLDivElement>(null);
  const [tokens, setTokens] = useState<Token[]>(() => initialTokenList(chainId));
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const [tokenIn, setTokenIn] = useState<Token | undefined>(tokens[0]);
  const [tokenOut, setTokenOut] = useState<Token | undefined>(tokens[1]);
  const amounts = useSwapAmounts();
  const {
    payAmount,
    receiveAmount,
    editedSide,
    invalidInput,
    setPayAmount,
    setReceiveAmount,
    setEditedSide,
    setPayInputIssue: setPayAmountInputIssue,
    setReceiveInputIssue: setReceiveAmountInputIssue,
  } = amounts;
  const [manualSlippageBps, setManualSlippageBps] = useState(getStoredSlippageBps);
  const [autoSlippageEnabled, setAutoSlippageEnabled] = useState(getStoredAutoSlippageEnabled);
  const {
    status,
    setStatus,
    preview,
    quoteResult,
    lastInternalQuoteResult,
    previewKey,
    executablePreviewKey,
    currentQuoteKey,
    quoteRate,
    quoteRateRef,
    estimatedQuoteActive,
    quotePollingActive,
    setQuoteFreshnessRevision,
    finalQuote,
    actions: quoteActions,
  } = useSwapQuoteState();
  const [selectionPoolKinds, setSelectionPoolKinds] = useState<Record<string, HandlerPoolKind>>({});
  const [selectionPoolKindReadyKey, setSelectionPoolKindReadyKey] = useState('');
  const [v2SelectionRevision, setV2Revision] = useState(0);
  const [selectionTaxRoutesByToken, setSelectionTaxRoutesByToken] = useState<Record<string, HandlerPreparedTaxRoutes>>({});
  const [selectionTaxRoutesReadyKey, setSelectionTaxRoutesReadyKey] = useState('');
  const selectionTaxReverseRouteCacheRef = useRef<HandlerTaxReverseRouteCache>(new Map());
  const [activeSwapMode, setActiveSwapMode] = useState<SwapMode>(() => standardSwapModeForChain(chainId));
  const unifiedOnchainMode = unifiedRuntime && isUnifiedOnchainSwapMode(activeSwapMode);
  const onchainTaxMode = isStandardOnchainSwapMode(activeSwapMode) || unifiedOnchainMode;
  const tradeTaxMode = onchainTaxMode || (unifiedRuntime && isInternalSwapMode(activeSwapMode));
  const [quoteCriticalWindowActive, quoteContextCurrent] = useQuoteCriticalWindow({
    chainId,
    editedSide,
    tokenInAddress: tokenIn?.address,
    tokenOutAddress: tokenOut?.address,
    amount: editedSide === 'pay' ? payAmount : receiveAmount,
    currentQuoteKey,
    resultKey: quoteResult?.requestKey,
    executablePreviewKey,
    status,
    onChange: props.onQuoteCriticalWindowChange,
  });
  const [approvalMode, setApprovalMode] = useState<SwapApprovalMode>(readSwapApprovalMode);
  const [expertModeEnabled, setExpertModeEnabled] = useState(false);
  const [recipientAddress, setRecipientAddress] = useState<Address>();
  const [recipientPolicy, setRecipientPolicy] = useState<'custom' | 'payer'>('custom');
  const recipientRequestIdRef = useRef(0);
  const nativeWrapSelection = tokenIn && tokenOut ? getNativeWrapPair(chainId, tokenIn, tokenOut) : undefined;
  const expertRecipientActive = expertModeEnabled
    && recipientPolicy === 'custom'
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
    if ((!isStandardOnchainSwapMode(activeSwapMode) || recipientPolicy === 'payer') && recipientAddress) setRecipientAddress(undefined);
  }, [activeSwapMode, recipientAddress, recipientPolicy]);
  const [activeInternalMatch, setActiveInternalMatch] = useState<InternalPoolMatch>();
  const [internalModeInitState, setInternalModeInitState] = useState<InternalModeInitState>();
  const [marketDetailsSnapshot, setMarketDetailsSnapshot] = useState<MarketDetailsSnapshot>();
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
  const balanceKeysRef = useRef<{ pay?: string; receive?: string; }>({});
  balanceKeysRef.current = { pay: payBalanceKey, receive: receiveBalanceKey };
  const updateTokenBalance = (side: EditedSide, value: string | undefined): void => {
    const key = balanceKeysRef.current[side];
    if (!key) return;
    setBalancesByToken((current) => current[key] === value ? current : { ...current, [key]: value });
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
  const dialogs = useSwapDialog(props.onBlockingModalChange);
  const activeDialog = dialogs.active;
  const selectorSide = activeDialog?.kind === 'select' ? activeDialog.side : null;
  const manageOpen = activeDialog?.kind === 'manage';
  const manageReturnSide = activeDialog?.kind === 'manage' ? activeDialog.returnSide : undefined;
  const tokenDialogOpen = selectorSide !== null || manageOpen;
  const settingsOpen = activeDialog?.kind === 'settings';
  const approvalManagementOpen = activeDialog?.kind === 'approvals';
  const chartOpen = activeDialog?.kind === 'chart';
  const routeDetailsOpen = activeDialog?.kind === 'route';
  const riskDialogSide = activeDialog?.kind === 'risk' ? activeDialog.side === 'pay' ? 'in' : 'out' : undefined;
  const tokenSelectionTouchedRef = useRef(false);
  const sharedTokensRef = useRef<Token[]>([]);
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
  const latestSwapAsyncContextRef = useRef<SwapAsyncContext>(
    buildSwapAsyncContext({ quoteKey: '', tokenIn: undefined, tokenOut: undefined, account: undefined }),
  );
  const [internalModeKind, setInternalModeKind] = useState<InternalPoolKind>();
  const [tokenSelectionReady, setTokenSelectionReady] = useState(false);
  const {
    pendingHistoryPairRef,
    navigationRevision: shareNavigationRevision,
    hydrated: shareUrlHydrated,
    setHydrated: setShareUrlHydrated,
  } = useSwapShareNavigation(() => setTokenSelectionReady(false));
  useEffect(() => {
    if ((!klineEnabled && chartOpen) || (!riskDetectionEnabled && riskDialogSide)) dialogs.close();
  }, [klineEnabled, chartOpen, riskDetectionEnabled, riskDialogSide, dialogs.close]);
  const tokenListRevalidateReady = useFirstScreenIdleReady(primaryStaticContentReady);
  const tokenBalancePrefetchReady = useFirstScreenIdleReady(
    primaryStaticContentReady && !quoteCriticalWindowActive,
    2_400,
  );
  const [
    activeBanners,
    bannerLoading,
    bannerError,
    retryBanner,
    rankingItems,
    rankingLoading,
    rankingError,
    retryRanking,
    tokenRankingRuntimeReady,
  ] = useSwapStaticContent(
    chainId,
    tokens,
    primaryStaticContentReady,
    quoteCriticalWindowActive,
    rankingVisible,
  );
  const SwapBanner = useLazyComponent(true, loadSwapBanner);
  const TokenSelectorResource = useLazyComponentResource(selectorSide !== null, loadTokenSelector);
  const TokenSelector = TokenSelectorResource.Component;
  const ManageTokensDialogResource = useLazyComponentResource(
    manageOpen || (selectorSide !== null && Boolean(TokenSelector)),
    loadManageTokensDialog,
  );
  const ManageTokensDialog = ManageTokensDialogResource.Component;
  const SwapSettingsDialog = useLazyComponent(settingsOpen, loadSwapSettingsDialog);
  const ApprovalManagementDialog = useLazyComponent(approvalManagementOpen, loadApprovalManagementDialog);
  const SwapChartDialog = useLazyComponent(klineEnabled && chartOpen, loadSwapChartDialog);
  const TokenRiskDialog = useLazyComponent(
    riskDetectionEnabled && Boolean(riskDialogSide),
    loadTokenRiskDialog,
  );
  const OnchainAdvancedRouteDialog = useLazyComponent(routeDetailsOpen, loadOnchainAdvancedRouteDialog);
  const TokenRankingPanel = useLazyComponent(
    rankingVisible && tokenRankingRuntimeReady,
    loadTokenRankingPanel,
  );
  const InternalModeInitEffectHost = useLazyComponent(
    isInternalSwapMode(activeSwapMode),
    loadInternalModeInitEffectHost,
  );
  const MarketDetailsEffectHost = useLazyComponent(Boolean(tokenIn && tokenOut), loadMarketDetailsEffectHost);
  const SelectionOrchestratorEffectHost = useLazyComponent(true, loadSelectionOrchestratorEffectHost);
  const gasSettings = useGasSpeedSettings({ chainId, wallet });
  const batchSettings = useBatchSettings({ wallet });
  latestSwapAsyncContextRef.current = buildSwapAsyncContext({
    quoteKey: currentQuoteKey,
    tokenIn,
    tokenOut,
    account: wallet?.account,
  });
  latestSwapStatusRef.current = status;

  useEffect(() => setPrimaryStaticContentReady(false), [chainId]);

  const handlePrimaryStaticContentReady = useCallback(() => {
    setPrimaryStaticContentReady(true);
    props.onPrimaryStaticContentReady?.();
  }, [props.onPrimaryStaticContentReady]);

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
  const marketBinding = isInternalSwapMode(activeSwapMode) ? internalModeInitState?.detailsBinding : undefined;
  const currentMarketDetails = [marketDetailsSnapshot, quoteResult ? quoteResult.marketDetails : lastInternalQuoteResult?.marketDetails]
    .find((snapshot) => snapshot && tokenIn && tokenOut && matchesMarketContext(snapshot, { chainId, tokenIn, tokenOut })
      && (!marketBinding || (snapshot.sourceId === marketBinding.sourceId && snapshot.revision === marketBinding.revision)));
  const marketTaxes = useMarketTaxes({ chainId, policyResolved: Boolean(currentMarketDetails || quoteResult),
    policy: currentMarketDetails ? currentMarketDetails.taxPolicy : quoteResult?.presentation?.taxPolicy,
    routeScopes: quoteResult && (quoteResult.presentation?.taxScopes ?? {}), exactOutput: editedSide === 'receive',
    tokenIn, tokenOut, tokenInRisk, tokenOutRisk,
  });
  const measuredBaseSlippageState = resolveAutoSlippageState({
    fallbackBps: manualSlippageBps,
    currentHandlerTaxDetails: onchainTaxMode && marketTaxes.policy.showPathTax ? handlerTaxDetails : undefined,
    thirdPartyTaxBps: onchainTaxMode ? marketTaxes.thirdPartyTaxBps : undefined,
    modeTaxEvidence: marketTaxes.evidence,
  });
  const exactOutTaxBps = editedSide === 'receive' && marketTaxes.policy.showPathTax
    ? handlerTaxDetails?.trustedBuyTaxBps
    : undefined;
  const taxSessionParts = [chainId, marketTaxes.policy.id, wallet?.chainId ?? '', wallet?.account?.toLowerCase() ?? '',
    effectiveRecipient?.toLowerCase() ?? ''];
  const taxContextKey = tokenIn && tokenOut && tradeTaxMode
    ? [...taxSessionParts, activeSwapMode, editedSide,
      tokenIn.address.toLowerCase(), tokenOut.address.toLowerCase()].join(':')
    : '';
  // 买/卖/转是代币属性；上下互换不改变它们的归属，总税率和账户模拟仍使用上面的方向上下文。
  const tokenTaxContextKey = tokenIn && tokenOut && tradeTaxMode
    ? [...taxSessionParts, ...[tokenIn.address.toLowerCase(), tokenOut.address.toLowerCase()].sort()].join(':')
    : '';
  const tradeMode = useTradeMode(taxContextKey, quoteResult?.sourceId);
  const protection = useTradeProtection(tradeMode.mode?.protection, {
    enabled: Boolean(wallet),
    chainId,
    walletChainId: wallet?.chainId,
    account: wallet?.account,
    recipient: effectiveRecipient,
    editedSide,
    payAmount,
    receiveAmount,
    currentQuoteKey,
    executablePreviewKey,
    quote: quoteResult,
    inputToken: tokenIn,
    outputToken: tokenOut,
    balanceReady: payBalance !== undefined,
    balanceSufficient: !hasInsufficientSwapBalance(payAmount, payBalance),
    allowanceContext,
    allowanceSnapshot,
  });
  const { account: dynamicSlippageResolution, base: legacyAutoSlippageState } = useSwapTaxCache({
    contextKey: taxContextKey,
    frozen: shouldPauseQuotePolling(submitAttempt.state.phase),
    executionKey: quoteResult ? tradeMode.mode?.protection?.executionKey(quoteResult) : undefined,
    account: protection.resolution,
    base: measuredBaseSlippageState,
  });
  const seedAutoSlippageActive = autoSlippageEnabled && legacyAutoSlippageState.available;
  const seedSlippageBps = seedAutoSlippageActive ? legacyAutoSlippageState.slippageBps : manualSlippageBps;
  const quoteSlippageBps = exactOutTaxBps !== undefined && seedAutoSlippageActive
    ? AUTO_SLIPPAGE_EXTRA_BPS : seedSlippageBps;
  const accountAwareOutputKey = autoSlippageEnabled ? protection.resolutionKey : 'ineligible';
  const activeDynamicSlippageIdentity = autoSlippageEnabled ? protection.requestIdentity : undefined;
  const latestDynamicSlippageIdentityRef = protection.identity;
  const effectiveSlippage = resolveEffectiveSlippage({
    autoSlippageEnabled,
    manualSlippageBps,
    legacyAuto: legacyAutoSlippageState,
    accountOutput: dynamicSlippageResolution,
  });
  const effectiveSlippageBps = effectiveSlippage.slippageBps;
  const quoteRequestSlippageBps = internalAggregatorIntent || tradeMode.mode?.protection?.quoteUsesEffectiveSlippage
    ? effectiveSlippageBps
    : quoteSlippageBps;
  const autoSlippageActive = effectiveSlippage.source === 'account-simulation'
    || effectiveSlippage.source === 'legacy-auto';
  const autoSlippageLoading = Boolean(
    autoSlippageEnabled
    && hasActiveAmount
    && !autoSlippageActive
    && (
      status === 'previewLoading'
      || handlerTaxLoading
      || dynamicSlippageResolution.status === 'pending'
    ),
  );
  const autoSlippageFailed = autoSlippageEnabled
    && !autoSlippageLoading
    && effectiveSlippage.source === 'manual-fallback';
  const valuation = useMemo(() => {
    if (!tokenIn || !tokenOut) return undefined;
    const activeValuationAmountUnits = editedSide === 'pay'
      ? safeDecimalToUnits(payAmount, tokenIn.decimals)
      : safeDecimalToUnits(receiveAmount, tokenOut.decimals);
    const currentValuationQuote = isPreviewFresh
      && quoteResult?.requestKey === currentQuoteKey
      && isCurrentQuoteAmount({
        quoteResult,
        editedSide,
        activeAmountUnits: activeValuationAmountUnits,
        context: { chainId, tokenIn: tokenIn.address, tokenOut: tokenOut.address },
      })
      ? quoteResult
      : undefined;
    return calculateUsdValuation({
      tokenIn,
      tokenOut,
      amountInUnits: safeDecimalToUnits(payAmount, tokenIn.decimals),
      amountOutUnits:
        safeDecimalToUnits(receiveAmount, tokenOut.decimals) ??
        preview?.expectedAmountOut ??
        preview?.requestedAmountOut,
      impactAmountInUnits: currentValuationQuote?.inputAmount,
      impactAmountOutUnits: currentValuationQuote?.outputAmount,
      knownTransactionTaxBps: marketTaxes.valuationTaxBps,
      calculateImpact: Boolean(currentValuationQuote),
      prices,
    });
  }, [
    currentQuoteKey,
    chainId,
    marketTaxes.valuationTaxBps,
    editedSide,
    isPreviewFresh,
    payAmount,
    preview,
    prices,
    quoteResult,
    receiveAmount,
    tokenIn,
    tokenOut,
  ]);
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
    // Connecting/changing accounts rebuilds the internal intent. Until it is ready,
    // the same internal pair must not be quoted as an ordinary market trade.
    if (isInternalSwapMode(activeSwapMode) && !currentInternalInitState) return undefined;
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
      recipient: effectiveRecipient,
      internalAggregatorIntent,
    };
  }, [
    activeSwapMode,
    chainId,
    editedSide,
    exactOutTaxBps,
    hasActiveAmount,
    internalQuoteIntent,
    effectiveRecipient,
    internalAggregatorIntent,
    currentInternalInitState,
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
    // A not-yet-loaded mode has no protection policy; it is not an ineligible policy.
    // Wait for this first load to avoid building a disposable precheck with incomplete facts.
    if (tradeMode.status !== 'ready') return '';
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
    tradeMode.status,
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
  // 四类内盘在产品层统一只开放 Exact Input；合约保留的 Exact Output 能力不从接收框触发。
  const receiveInputReadonly = isInternalReceiveInputReadonly(activeSwapMode);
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
  const QuoteDetails = useLazyComponent(
    hasActiveAmount && !quoteCriticalWindowActive,
    loadQuoteDetails,
  );
  const RecipientField = useLazyComponent(expertRecipientActive, loadRecipientField);
  const routeDetails = displayQuoteResult?.preview?.route?.advancedDetails;
  const nativeWrapPair = displayQuoteResult?.sourceId === 'native-wrap' ? nativeWrapSelection : undefined;
  const accountProtectionRequired = Boolean(activeDynamicSlippageIdentity)
    && (!displayQuoteResult || tradeMode.mode?.protection?.measurementRequiredForSubmit?.(displayQuoteResult) !== false);
  const accountProtectionReady = accountProtectionRequired
    ? effectiveSlippage.source === 'account-simulation'
    || dynamicSlippageResolution.status === 'ready'
    || dynamicSlippageResolution.status === 'unavailable'
    : undefined;
  const accountProtectionBlockedMessage = effectiveSlippage.blocked
    ? effectiveSlippage.blocked === 'zero-output'
      ? t('The simulated actual received amount is zero. This trade has been blocked.')
      : t('The required automatic slippage exceeds 80%. This trade has been blocked.')
    : accountProtectionRequired
      && dynamicSlippageResolution.status === 'blocked'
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
  const priceQuoteResult = displayQuoteResult ?? (tokenIn && tokenOut && isQuoteRateUsable(quoteRate, {
    chainId, tokenIn: tokenIn.address, tokenOut: tokenOut.address, quoteSide: editedSide === 'receive' ? 'EXACT_OUTPUT' : 'EXACT_INPUT',
  }) ? quoteRate.priceQuote : undefined);
  const priceContextKey = buildHandlerPriceContextKey(chainId, priceQuoteResult);
  const routeBasedPrices = selectionPolicyForMode(activeSwapMode).routeBasedPrices;
  const tokenPriceKey = useMemo(
    () => pricePoolKindsReady && activePriceTokens.length && (!routeBasedPrices || priceQuoteResult)
      ? priceContextKey.startsWith('aggregator-price:')
        ? buildHandlerPriceCacheKey(chainId, activePriceTokens, knownPricePoolKinds, priceContextKey)
        : buildTokenPricePollingCacheKey(chainId, activePriceTokens, knownPricePoolKinds)
      : '',
    [activePriceTokens, chainId, knownPricePoolKinds, pricePoolKindsReady, priceContextKey, routeBasedPrices, priceQuoteResult],
  );

  useEffect(() => {
    if (tokenPriceKey) setPrices(getCachedPrices(tokenPriceKey) ?? {});
    else setPrices({});
  }, [tokenPriceKey]);

  useSwapRefreshEffect({
    quoteActions,
    activePriceTokens,
    activeSwapMode,
    approvalMode,
    allowanceReadinessKey,
    allowanceContext,
    allowanceRefreshIntervalMs: getSwapRefreshIntervalMs(chainId, 'allowance'),
    balanceDirtyKey,
    baseSlippageBps: effectiveSlippageBps,
    accountProtectionBlocked: autoSlippageEnabled && Boolean(protection.requestIdentity)
      && protection.resolution.status === 'blocked',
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
    priceQuoteResult,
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
    submitAttemptRef: submitAttempt.current,
    pendingSwapRefreshRunKeyRef,
    readinessPrecheckKeyRef,
    swapRefreshHandleRef,
    clearTransientQuoteError: () => {
      if (!transientQuoteErrorActiveRef.current) return;
      transientQuoteErrorActiveRef.current = false;
      setError('');
    },
    setTransientQuoteError: (next) => {
      transientQuoteErrorActiveRef.current = true;
      setError(next);
    },
    setInternalModeKind,
    clearInit: setInternalModeInitState,
    setPayAmount,
    setPayBalance,
    setPriceRefreshKey,
    setPrices,
    setQuoteBlockingMessage,
    setReadinessPrecheckReadyKey,
    setReceiveAmount,
    setReceiveBalance,
    setStatus,
    reselect: requestInteractiveSelectionWarmup,
  });

  function updateManualSlippageBps(bps: number): void {
    const nextBps = clampSlippageBps(bps);
    clearQuoteBlockingMessage();
    setAutoSlippageEnabled(false);
    storeAutoSlippageEnabled(false);
    setManualSlippageBps(nextBps);
    storeSlippageBps(nextBps);
    requestInteractiveSelectionWarmup();
  }

  function updateAutoSlippageEnabled(enabled: boolean): void {
    clearQuoteBlockingMessage();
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
    amounts.clear();
    setStatus('idle');
    quoteActions.clear('amount');
    setError('');
    clearQuoteBlockingMessage();
  }

  function requestInteractiveSelectionWarmup(): void {
    setSelectionIntentRevision((revision) => revision + 1);
  }

  function preloadAmountInputRuntime(): void {
    const runtimePromises: Promise<unknown>[] = [
      loadHandlerTaxEffectHost(),
      preloadSwapRefreshRuntime(chainId),
      preloadSelectionOrchestratorRuntime(chainId),
    ];
    if (!unifiedRuntime) runtimePromises.push(preloadRouteFiRouteDiscovery());
    void Promise.all(runtimePromises).catch(() => undefined);
  }

  useEffect(() => {
    let ignore = false;
    tokenSelectionTouchedRef.current = false;
    sharedTokensRef.current = [];
    setShareUrlHydrated(false);
    setTokenSelectionReady(false);
    if (shareNavigationRevision > 0) {
      resetQuoteAfterTokenChange();
      amounts.clear();
    }
    const initialTokens = initialTokenList(chainId);
    const linkedNetwork = swapNetworkFromPath(window.location.pathname);
    const sharePair = linkedNetwork?.networkKind === 'evm' && linkedNetwork.chainId === chainId
      ? readSwapSharePair(window.location.pathname, window.location.search)
      : { kind: 'absent' } as const;
    const awaitTokenListBeforePersisting = sharePair.kind === 'pair'
      || hasUnresolvedStoredTokenSelection(chainId, initialTokens);
    const selected = resolveStoredTokenSelection(chainId, initialTokens);
    setTokens(initialTokens);
    setTokenIn(sharePair.kind === 'pair' ? undefined : selected.tokenIn);
    setTokenOut(sharePair.kind === 'pair' ? undefined : selected.tokenOut);
    setTokenSelectionReady(!awaitTokenListBeforePersisting);
    if (!awaitTokenListBeforePersisting) {
      if (sharePair.kind === 'invalid') setError(t('Shared token link could not be opened. Showing your saved pair.'));
      setShareUrlHydrated(true);
      return undefined;
    }
    void import('./swap-share-selection')
      .then((runtime) => runtime.loadInitialSwapSelection(chainId, initialTokens, sharePair))
      .then((resolved) => {
        if (ignore) return;
        setTokens(resolved.tokens);
        if (!tokenSelectionTouchedRef.current) {
          sharedTokensRef.current = resolved.sharedTokens;
          setTokenIn(resolved.tokenIn);
          setTokenOut(resolved.tokenOut);
          if (resolved.shareFailed) {
            pendingHistoryPairRef.current = { kind: 'invalid' };
            setError(t('Shared token link could not be opened. Showing your saved pair.'));
          }
          return;
        }
        setTokenIn((current) => refreshTokenFromList(current, resolved.tokens));
        setTokenOut((current) => refreshTokenFromList(current, resolved.tokens));
      })
      .catch(() => {
        if (ignore || tokenSelectionTouchedRef.current) return;
        setTokenIn(selected.tokenIn);
        setTokenOut(selected.tokenOut);
        if (sharePair.kind !== 'absent') {
          pendingHistoryPairRef.current = { kind: 'invalid' };
          setError(t('Shared token link could not be opened. Showing your saved pair.'));
        }
      })
      .finally(() => {
        if (!ignore) {
          setTokenSelectionReady(true);
          setShareUrlHydrated(true);
        }
      });
    return () => {
      ignore = true;
    };
  }, [chainId, shareNavigationRevision]);

  useEffect(() => {
    if (selectorSide === null && !tokenListRevalidateReady) return;
    const controller = new AbortController();
    let active = true;
    void loadSwapTokenListRuntime()
      .then(async (runtime) => {
        const cached = await runtime.loadSwapTokenList(chainId);
        if (active) {
          setTokens(includeSharedTokens(cached, sharedTokensRef.current));
          setTokenIn((current) => refreshTokenFromList(current, cached));
          setTokenOut((current) => refreshTokenFromList(current, cached));
        }
        return runtime.refreshIfChanged(chainId, tokensRef.current, controller.signal);
      })
      .then((merged) => {
        if (!active || !merged) return;
        setTokens(includeSharedTokens(merged, sharedTokensRef.current));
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
    if (!tokenSelectionReady || !shareUrlHydrated || !tokenIn || !tokenOut) return undefined;
    let active = true;
    void import('./swap-share-writer-runtime')
      .then(({ syncEvmSwapShareUrl }) => {
        if (active) syncEvmSwapShareUrl({ chainId, tokenIn, tokenOut, tokens, pendingHistoryPairRef });
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [chainId, shareUrlHydrated, tokenIn, tokenOut, tokenSelectionReady, tokens]);

  useEffect(() => {
    quoteActions.clearInternalDetails();
  }, [chainId, tokenIn?.address, tokenOut?.address]);

  const selectionEffect:SelectionOrchestratorEffectInput = {
    chainId,
    tokenIn,
    tokenOut,
    owner: wallet?.account,
    recipient: effectiveRecipient,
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
    setRecipientPolicy,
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
    setQuoteRate: quoteActions.rememberRate,
  };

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
        quoteSide: editedSide === 'pay' ? 'exactIn' : 'exactOut',
        unifiedMode: isInternalSwapMode(activeSwapMode)
          ? 'internal'
          : tokenIn.v2Routing || tokenOut?.v2Routing
            ? 'parent-child'
            : 'standard',
      }))
      .catch(() => undefined);
  }, [
    activeSwapMode,
    chainId,
    editedSide,
    selectionPoolKindReadyKey,
    selectionPoolTypeKey,
    tokenIn,
    tokenOut,
    wallet?.account,
  ]);

  const requestExecutableQuoteRefresh = useSwapQuoteRequest({
    quoteActions,
    recipient: effectiveRecipient,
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
    wallet,
    payAmount,
    receiveAmount,
    quoteResult,
    currentQuoteKey,
    quoteRateRef,
    pendingSwapRefreshRunKeyRef,
    readinessPrecheckKeyRef,
    quoteInputBurstRef,
    swapRefreshHandleRef,
    latestSwapAsyncContextRef,
    setError,
    clearQuoteBlockingMessage,
    setStatus,
    setReceiveAmount,
    setPayAmount,
    setQuoteBlockingMessage,
    setQuoteRefreshRequestRevision,
  });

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
  const approvalUiContextKey = hasActiveAmount
    && !nativeWrapSelection
    && allowanceReadinessKey
    ? [allowanceReadinessKey, approvalMode, activeSwapMode, wallet?.chainId ?? '',
      tokenOut?.address.toLowerCase() ?? '', editedSide, effectiveRecipient?.toLowerCase() ?? ''].join(':')
    : '';
  const approvalState = useSwapApprovalUiState(
    approvalUiContextKey,
    finalQuote?.approval?.decision.plan,
    allowanceReadinessActive
      ? swapAllowanceReady
      : Boolean(finalQuote?.approval?.decision.plan),
    finalQuote?.needApprove,
  );
  const balanceReady = wallet && tokenIn && hasActiveAmount ? payBalance !== undefined : undefined;
  const invalidateRecipientCalldata = () => {
    recipientRequestIdRef.current += 1;
    readinessPrecheckKeyRef.current = '';
    setReadinessPrecheckReadyKey('');
    quoteActions.prepareExecution(undefined);
  };
  const recipientControlsDisabled = isSubmitAttemptLoading(submitAttempt.state.phase);
  const approvalModeControlsDisabled = isSubmitAttemptLoading(submitAttempt.state.phase);

  const { submit, preload: preloadSubmit } = useSwapSubmit({
    quoteActions,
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
    quoteBlockingMessage: accountProtectionBlockedMessage || quoteBlockingMessage,
    quoteResult,
    receiveAmount,
    selectedGasSpeed: gasSettings.selectedGasSpeed,
    slippageBps: effectiveSlippageBps,
    quoteSlippageBps: quoteRequestSlippageBps,
    accountProtectionRequired,
    accountProtectionReady,
    accountProtectionIdentity: activeDynamicSlippageIdentity,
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
    setEditedSide,
    setError: setActionError,
    setInternalModeKind,
    setPayAmount,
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
    quoteActions.clear('pair');
    setInternalModeKind(undefined);
    setError('');
    if (editedSide === 'pay') setReceiveAmount('');
    else setPayAmount('');
  }

  const toggleRanking = () => {
    const next = !rankingVisible;
    writeTokenRankingVisibility(next);
    setRankingVisible(next);
    if (next) retryRanking();
  };

  const preloadTokenSelector = () => {
    const startedAt = __DEV_EVENT_LOG__ ? performance.now() : 0;
    if (__DEV_EVENT_LOG__) {
      void import('../../../domains/quotes/quote-timing').then((timing) => {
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
        void import('../../../domains/quotes/quote-timing').then((timing) => {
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
    pendingHistoryPairRef.current = null;
    resetQuoteAfterTokenChange();
    setTokenIn(pair.tokenIn);
    setTokenOut(pair.tokenOut);
    amounts.clear();
    requestInteractiveSelectionWarmup();
    const scrollToSwap = () => swapAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(scrollToSwap);
    else window.setTimeout(scrollToSwap, 0);
  };

  const selectToken = (token: Token, selectedBalance?: string) => {
    const side = selectorSide;
    const internalTokenSelectionResolver = getInternalTokenSelectionResolver();
    nativeMaxRequestRef.current += 1;
    nativeMaxSnapshotRef.current = '';
    tokenSelectionTouchedRef.current = true;
    pendingHistoryPairRef.current = null;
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
      dialogs.close();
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
        amounts.clear();
      } else if (selection.nextPayAmount !== undefined) {
        setPayAmount(selection.nextPayAmount);
      } else if (selection.nextReceiveAmount !== undefined) {
        setReceiveAmount(selection.nextReceiveAmount);
      }
    }
    dialogs.close();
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
    pendingHistoryPairRef.current = null;
    nativeMaxRequestRef.current += 1;
    nativeMaxSnapshotRef.current = '';
    resetQuoteAfterTokenChange();
    // 方向改变后旧 match 仍指向上一轮主币侧，必须先失效，等待 selection 以新方向重建。
    setActiveInternalMatch(undefined);
    setInternalModeInitState(undefined);
    setTokenIn(previousTokenOut);
    setTokenOut(previousTokenIn);
    // 100% 复用快捷金额的统一可编辑精度规则，避免旧被动报价带着完整精度进入主动输入框。
    amounts.reverse({ payAmount, receiveAmount }, previousTokenOut?.decimals, previousTokenIn?.decimals);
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
    const writePassiveAmount = side === 'pay' ? setReceiveAmount : setPayAmount;
    const clearEstimate = () => {
      quoteActions.showEstimate(false);
      writePassiveAmount('');
    };
    if (!tokenIn || !tokenOut || !value || Number(value) <= 0) {
      clearEstimate();
      return;
    }
    if (getNativeWrapPair(chainId, tokenIn, tokenOut)) {
      quoteActions.showEstimate(false);
      writePassiveAmount(limitDecimalPlaces(value, side === 'pay' ? tokenOut.decimals : tokenIn.decimals));
      setStatus('previewLoading');
      return;
    }
    if (!quoteRate || !isQuoteRateUsable(quoteRate, {
      chainId,
      tokenIn: tokenIn.address,
      tokenOut: tokenOut.address,
      quoteSide: side === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
    })) {
      clearEstimate();
      return;
    }
    try {
      const activeToken = side === 'pay' ? tokenIn : tokenOut;
      const passiveToken = side === 'pay' ? tokenOut : tokenIn;
      const amount = decimalToUnits(value, activeToken.decimals);
      const estimate = side === 'pay' ? estimateAmountOut(amount, quoteRate) : estimateAmountIn(amount, quoteRate);
      const display = routeFiDisplayAmount(estimate, quoteRate.quoteSource, side === 'pay' ? 'receive' : 'pay', tokenIn, tokenOut);
      writePassiveAmount(display ? limitDecimalPlaces(unitsToDecimal(display, passiveToken.decimals), passiveToken.decimals) : '');
      // Local estimates remain display-only until the selected engine confirms.
      quoteActions.showEstimate(true);
      setStatus('previewLoading');
    } catch {
      clearEstimate();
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
      {SelectionOrchestratorEffectHost ? <SelectionOrchestratorEffectHost {...selectionEffect} /> : null}
      {MarketDetailsEffectHost ? <MarketDetailsEffectHost chainId={chainId} tokenIn={tokenIn} tokenOut={tokenOut}
        binding={marketBinding} bindingPending={isInternalSwapMode(activeSwapMode) && !marketBinding}
        onSnapshot={setMarketDetailsSnapshot} /> : null}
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
          onSnapshot={(snapshot) => {
            setAllowanceSnapshot(snapshot);
            if (snapshot.status !== 'ready') {
              setReadinessPrecheckReadyKey('');
              quoteActions.prepareExecution(undefined);
              return;
            }
            setAllowanceSnapshotRevision(snapshot.revision);
            setReadinessPrecheckReadyKey(allowanceReadinessKey);
          }}
          onExplicitInvalidation={() => {
            setAllowanceSnapshot(undefined);
            readinessPrecheckKeyRef.current = '';
            setReadinessPrecheckReadyKey('');
            quoteActions.prepareExecution(undefined);
          }}
          onTradeRecorded={props.onTradeRecorded}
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
                onRetry={retryBanner}
                onSettled={handlePrimaryStaticContentReady}
              />
            )
            : <SwapBannerPlaceholder />}
          <div class="swap-card-slot" ref={swapAnchorRef}>
            <SwapPanel
              sourceId={quoteResult?.sourceId}
              modeKey={activeSwapMode}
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
              invalidInput={invalidInput}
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
              error={accountProtectionBlockedMessage || quoteBlockingMessage || error}
              balanceReady={balanceReady}
              protectionBlocked={Boolean(accountProtectionBlockedMessage)}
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
              onOpenChart={klineEnabled ? () => dialogs.open({ kind: 'chart' }) : undefined}
              rankingVisible={rankingVisible}
              onToggleRanking={toggleRanking}
              onOpenHistory={props.onOpenHistory}
              onOpenRisk={riskDetectionEnabled ? (side) => dialogs.open({ kind: 'risk', side: side === 'in' ? 'pay' : 'receive' }) : undefined}
              onPayAmount={(value) => {
                nativeMaxRequestRef.current += 1;
                nativeMaxSnapshotRef.current = '';
                clearQuoteBlockingMessage();
                const next = tokenIn ? limitDecimalPlaces(value, tokenIn.decimals) : value;
                if (__DEV_EVENT_LOG__) {
                  void import('../../../domains/quotes/quote-timing').then((timing) => {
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
                amounts.edit('pay', next);
                applyLocalEstimate('pay', next);
              }}
              onPayInputIssue={setPayAmountInputIssue}
              onReceiveAmount={(value) => {
                if (receiveInputReadonly) return;
                nativeMaxRequestRef.current += 1;
                nativeMaxSnapshotRef.current = '';
                clearQuoteBlockingMessage();
                const next = tokenOut ? limitDecimalPlaces(value, tokenOut.decimals) : value;
                if (__DEV_EVENT_LOG__) {
                  void import('../../../domains/quotes/quote-timing').then((timing) => {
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
                amounts.edit('receive', next);
                applyLocalEstimate('receive', next);
              }}
              onReceiveInputIssue={setReceiveAmountInputIssue}
              onSelectPayToken={() => dialogs.open({ kind: 'select', side: 'pay' })}
              onSelectReceiveToken={() => dialogs.open({ kind: 'select', side: 'receive' })}
              onAmountIntent={preloadAmountInputRuntime}
              onTokenSelectorIntent={preloadTokenSelector}
              onSwitchTokens={switchTokens}
              onSettings={() => dialogs.open({ kind: 'settings' })}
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
                    tradeState={tradeTaxMode
                      ? {
                        contextKey: taxContextKey,
                        tokenTaxContextKey,
                        exactInput: editedSide === 'pay',
                        loading: status === 'previewLoading',
                        baseTax: legacyAutoSlippageState,
                        accountOutput: dynamicSlippageResolution,
                        account: wallet?.account,
                        tokenInRisk: tokenInRisk,
                        tokenOutRisk: tokenOutRisk,
                      }
                      : undefined}
                    marketDetails={selectMarketDetails(currentMarketDetails, tokenIn, tokenOut)}
                    taxes={marketTaxes}
                    taxDetails={onchainTaxMode ? handlerTaxDetails : undefined}
                    taxLoading={onchainTaxMode && handlerTaxLoading}
                    onEditSlippage={() => dialogs.open({ kind: 'settings' })}
                    onOpenRouteDetails={routeDetails ? () => dialogs.open({ kind: 'route' }) : undefined}
                  />
                ) : null
              }
            />
          </div>
        </div>
        {rankingVisible ? TokenRankingPanel ? (
          <TokenRankingPanel
            key={chainId}
            items={rankingItems}
            locale={props.locale ?? 'en-US'}
            loading={rankingLoading}
            error={rankingError}
            onRetry={retryRanking}
            onBuy={buyRankingToken}
          />
        ) : <TokenRankingLoading /> : null}
      </section>
      <TokenDialogShell
        open={tokenDialogOpen}
        mode={manageOpen ? 'manage' : 'select'}
        title={selectorSide === 'pay' ? t('Select pay token') : t('Select receive token')}
        loading={manageOpen ? !ManageTokensDialog : !TokenSelector}
        loadFailed={(manageOpen ? ManageTokensDialogResource : TokenSelectorResource).status === 'error'}
        onRetryLoad={(manageOpen ? ManageTokensDialogResource : TokenSelectorResource).retry}
        managedTokenCount={customTokens.length}
        onClose={dialogs.close}
        onManage={selectorSide ? () => dialogs.open({ kind: 'manage', returnSide: selectorSide }) : undefined}
        onBack={manageReturnSide ? () => dialogs.open({ kind: 'select', side: manageReturnSide }) : undefined}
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
            pairTokens={currentMarketDetails?.pairTokens ?? internalModePairTokens}
            onClose={dialogs.close}
            onSelect={selectToken}
            onImportToken={importToken}
            onManage={() => dialogs.open({ kind: 'manage', returnSide: selectorSide })}
          />
        ) : null}
        {manageOpen && ManageTokensDialog ? (
          <ManageTokensDialog
            embedded
            open
            tokens={customTokens}
            onClose={dialogs.close}
            onBack={manageReturnSide ? () => dialogs.open({ kind: 'select', side: manageReturnSide }) : undefined}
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
          expertModeEnabled={expertModeEnabled && recipientPolicy === 'custom' && !isInternalSwapMode(activeSwapMode)}
          expertModeDisabled={recipientControlsDisabled || recipientPolicy === 'payer' || isInternalSwapMode(activeSwapMode)}
          preciseApprovalEnabled={approvalMode === 'exact'}
          preciseApprovalDisabled={approvalModeControlsDisabled}
          approvalManagementDisabled={!wallet}
          onClose={dialogs.close}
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
            dialogs.open({ kind: 'approvals' });
          }}
        />
      ) : null}
      {ApprovalManagementDialog && wallet ? (
        <ApprovalManagementDialog
          open={approvalManagementOpen}
          chainId={chainId}
          wallet={wallet}
          gasOverrides={gasSettings.gasPriceWei ? { gasPrice: gasSettings.gasPriceWei } : undefined}
          onClose={dialogs.close}
          onBack={() => {
            dialogs.open({ kind: 'settings' });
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
          onClose={dialogs.close}
        />
      ) : null}
      {TokenRiskDialog ? (
        <TokenRiskDialog
          open={Boolean(riskDialogSide)}
          token={riskDialogSide === 'in' ? tokenIn : tokenOut}
          risk={riskDialogSide === 'in' ? tokenInRisk : tokenOutRisk}
          loading={riskDialogSide === 'in' ? tokenInRiskLoading : tokenOutRiskLoading}
          onClose={dialogs.close}
        />
      ) : null}
      {OnchainAdvancedRouteDialog && routeDetails ? (
        <OnchainAdvancedRouteDialog
          open={routeDetailsOpen}
          details={routeDetails}
          tokens={tokens}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          onClose={dialogs.close}
        />
      ) : null}
    </>
  );
}
