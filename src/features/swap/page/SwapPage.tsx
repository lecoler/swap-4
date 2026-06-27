import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getChain, ZERO_ADDRESS } from '../../../config/chains';
import { getEnv } from '../../../config/env';
import { calculateUsdValuation, type ValuationResult } from '../../../domains/market/usd-valuation';
import { formatOnChainError } from '../../../shared/errors/onchain-error';
import type { GoPlusClient } from '../../../domains/risk/goplus';
import { t } from '../../../shared/i18n';
import { friendlyError } from '../../../domains/routefi/errors';
import type { Address, FinalQuote, PreviewQuote, Token } from '../../../domains/routefi/types';
import type { RouteFiOnchainRoute } from '../../../domains/routefi/onchain/types';
import { createDefaultQuoteSourceRegistry } from '../../../domains/quotes/default-quote-source-registry';
import type { QuoteResult, QuoteSide as SourceQuoteSide } from '../../../domains/quotes/quote-source';
import { findInternalRaisedToken } from '../../../domains/quotes/internal/internal-raised-tokens';
import type { InternalPoolKind, InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import { requestQuoteFromRegistry } from '../../../domains/quotes/quote-polling';
import { decimalToUnits, limitDecimalPlaces, percentDecimalAmount, unitsToDecimal } from '../../../shared/amount';
import { buildQuoteCacheKey, getCachedPreview, setCachedPreview } from '../quote/quote-cache';
import { deriveQuoteDisplayState, selectDisplayQuoteResult } from '../quote/quote-display';
import {
  buildQuoteRate,
  estimateAmountIn,
  estimateAmountOut,
  isQuoteRateUsable,
  type QuoteRate,
} from '../quote/quote-estimate';
import { buildPreviewRequest } from '../quote/quote-mapping';
import { quoteSideFromEditedSide, type EditedSide } from '../core/quote-mode';
import { resolveStoredTokenSelection, storeTokenSelection } from '../core/token-selection';
import { clampSlippageBps, getStoredSlippageBps, storeSlippageBps } from '../../../shared/settings/slippage';
import type { SwapStatus } from '../tx/swap-machine';
import {
  clearCustomTokens,
  getCustomTokens,
  removeCustomToken,
  saveCustomToken,
} from '../../../domains/tokens/custom-tokens';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import { applyTokenPairSelection } from '../../../domains/tokens/token-pair-selection';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { buildTokenRegistry } from '../../../domains/tokens/token-registry';
import { getNativeWrapPair, getWrappedNative, type NativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { loadTokenList } from '../../../domains/tokens/load-token-list';
import { switchWalletChain } from '../../../domains/wallet/eip1193';
import { supportsAtomicBatch } from '../../../domains/wallet/eip5792';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { RouteFiExecutionMode } from '../../../domains/routefi/onchain/final-quote';
import { useGasSpeedSettings } from '../../../domains/wallet/use-gas-speed-settings';
import { useBatchSettings } from '../../../domains/wallet/use-batch-settings';
import { useFastSwapSettings } from '../../../domains/wallet/use-fast-swap-settings';
import { resolveGasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import { notifyTx, notifyTxSubmitted } from '../../../domains/tx/tx-notifications';
import { SwapPanel } from '../../../components/SwapPanel';
import { useLazyComponent } from '../../../hooks/useLazyComponent';
import { buildTokenPricePollingCacheKey, PRICE_ACTIVE_POLL_INTERVAL_MS, PRICE_IDLE_POLL_INTERVAL_MS } from '../../../hooks/useTokenPricePolling';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import {
  combinePairTax,
  commonTokenTaxResult,
  isHandlerTaxExcludedToken,
  simulateHandlerTokenTaxes,
  type HandlerTaxResult,
} from '../../../domains/handler/handler-tax';
import type { RefreshTaskHandle } from '../../../shared/scheduler/global-refresh-scheduler';
import { getCachedPrices } from '../../../domains/market/price-cache';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { writeApprovedAllowanceFromTx } from '../tx/allowance-readiness';
import { QUOTE_DEBOUNCE_MS } from './swap-page-constants';
import { loadInternalMode } from './internal-mode-loaders';
import {
  buildInternalModeInitKey,
  buildKnownHandlerPoolKinds,
  buildSwapAsyncContext,
  fallbackTokens,
  getRouteFiRouteFromQuoteResult,
  hasPositiveDisplayAmount,
  initialTokenList,
  internalRaisedMatches,
  isAbortError,
  isInternalSwapMode,
  isNativeWrappedEquivalent,
  isPricePoolKindsReadyForSwap,
  missingMetadataAddresses,
  nativeWrapRouteFallback,
  nativeWrapSubmitText,
  nativeWrapTxTitle,
  previewInput,
  previewOutput,
  refreshTokenFromList,
  resolveDefaultOppositeToken,
  resolveDisplayedInternalRaisedAddress,
  resolveQuoteReadyStatus,
  routeFiDisplayAmount,
  safeDecimalToUnits,
  sameSwapAsyncContext,
  sameTokenAddress,
  toSourceQuoteSide,
  unavailableHandlerTaxResult,
  uniqueHandlerTaxTokens,
  uniqueNonCommonHandlerTokens,
  writeInternalInitAllowance,
} from './swap-page-helpers';
import { useTokenRisk } from './use-token-risk';
import { usePostTxRefresh } from './use-post-tx-refresh';
import { useSelectionOrchestratorEffect } from './use-selection-orchestrator-effect';
import { useSwapRefreshEffect } from './use-swap-refresh-effect';
import type {
  InternalModeInitState,
  SwapAsyncContext,
  SwapPageProps,
} from './swap-page-types';

export { isPricePoolKindsReadyForSwap } from './swap-page-helpers';

const quoteRegistry = createDefaultQuoteSourceRegistry();

const loadTokenSelector = () => import('../../../components/TokenSelector').then((module) => module.TokenSelector);
const loadManageTokensDialog = () => import('../../../components/ManageTokensDialog').then((module) => module.ManageTokensDialog);
const loadSwapSettingsDialog = () => import('../../../components/SwapSettingsDialog').then((module) => module.SwapSettingsDialog);
const loadSwapChartDialog = () => import('../../../components/SwapChartDialog').then((module) => module.SwapChartDialog);
const loadTokenRiskDialog = () => import('../../../components/TokenRiskDialog').then((module) => module.TokenRiskDialog);
const loadRouteFiAdvancedRouteDialog = () =>
  import('../../../components/RouteFiAdvancedRouteDialog').then((module) => module.RouteFiAdvancedRouteDialog);
const loadQuoteDetails = () => import('../../../components/QuoteDetails').then((module) => module.QuoteDetails);

async function buildFinalQuoteForSource(input: {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken: Token;
  account: `0x${string}`;
  routeFiExecutionMode?: RouteFiExecutionMode;
}): Promise<FinalQuote> {
  if (input.quote.sourceId === 'native-wrap') {
    const { buildNativeWrapFinalQuote } = await import('../../../domains/quotes/native-wrap/native-wrap-final-quote');
    return buildNativeWrapFinalQuote({
      chainId: input.chainId,
      inputToken: input.inputToken,
      outputToken: input.outputToken,
      inputAmount: input.quote.inputAmount ?? '0',
      account: input.account,
    });
  }
  if (input.quote.sourceId === 'routefi') {
    const { buildRouteFiOnchainFinalQuote } = await import('../../../domains/routefi/onchain/final-quote');
    return buildRouteFiOnchainFinalQuote({
      chainId: input.chainId,
      quote: input.quote,
      inputToken: input.inputToken,
      account: input.account,
      executionMode: input.routeFiExecutionMode ?? 'fixed-route',
    });
  }

  const { buildInternalFinalQuote } = await import('../../../domains/quotes/internal/internal-trade-plan');
  return buildInternalFinalQuote({
    chainId: input.chainId,
    quote: input.quote,
    inputToken: input.inputToken,
    account: input.account,
  });
}

async function resolveRaisedToken(
  chainId: number,
  kind: InternalPoolKind,
  address: string,
  tokens: Token[],
): Promise<Token | undefined> {
  const existing = tokens.find((token) => sameTokenAddress(token.address, address));
  if (existing) return existing;
  const raised = findInternalRaisedToken(kind, address);
  if (!raised) {
    if (kind !== 'openfour' || sameTokenAddress(address, ZERO_ADDRESS)) return undefined;
    try {
      const { resolveTokenMetadata } = await import('../../../domains/tokens/token-metadata');
      return await resolveTokenMetadata(chainId, address, { knownTokens: tokens });
    } catch {
      return undefined;
    }
  }
  const chain = getChain(chainId);
  return {
    chainId,
    address: raised.address,
    symbol: raised.symbol,
    name: sameTokenAddress(raised.address, ZERO_ADDRESS) ? chain.nativeCurrency.name : raised.symbol,
    decimals: raised.decimals,
  };
}

export function SwapPage(props: SwapPageProps) {
  const { chainId, wallet } = props;
  const [tokens, setTokens] = useState<Token[]>(() => initialTokenList(chainId));
  const [tokenIn, setTokenIn] = useState<Token | undefined>(tokens[0]);
  const [tokenOut, setTokenOut] = useState<Token | undefined>(tokens[1]);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [editedSide, setEditedSide] = useState<EditedSide>('pay');
  const [slippageBps, setSlippageBps] = useState(() => getStoredSlippageBps());
  const [status, setStatus] = useState<SwapStatus>('idle');
  const [preview, setPreview] = useState<PreviewQuote>();
  const [quoteResult, setQuoteResult] = useState<QuoteResult>();
  const [seedQuoteResult, setSeedQuoteResult] = useState<QuoteResult>();
  const [lastInternalQuoteResult, setLastInternalQuoteResult] = useState<QuoteResult>();
  const [previewKey, setPreviewKey] = useState('');
  const [executablePreviewKey, setExecutablePreviewKey] = useState('');
  const [currentQuoteKey, setCurrentQuoteKey] = useState('');
  const [quoteRate, setQuoteRate] = useState<QuoteRate>();
  const [estimatedQuoteActive, setEstimatedQuoteActive] = useState(false);
  const [quotePollingActive, setQuotePollingActive] = useState(false);
  const [finalQuote, setFinalQuote] = useState<FinalQuote>();
  const [selectionPoolKinds, setSelectionPoolKinds] = useState<Record<string, HandlerPoolKind>>({});
  const [selectionPoolKindReadyKey, setSelectionPoolKindReadyKey] = useState('');
  const [selectionTaxExpectedOutByToken, setSelectionTaxExpectedOutByToken] = useState<Record<string, bigint>>({});
  const [selectionTaxExpectedOutReadyKey, setSelectionTaxExpectedOutReadyKey] = useState('');
  const [activeSwapMode, setActiveSwapMode] = useState<SwapMode>('routefi');
  const [activeInternalMatch, setActiveInternalMatch] = useState<InternalPoolMatch>();
  const [internalModeInitState, setInternalModeInitState] = useState<InternalModeInitState>();
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [priceRefreshKey, setPriceRefreshKey] = useState(0);
  const [handlerTaxDetails, setHandlerTaxDetails] = useState<HandlerTaxResult | null>(null);
  const [handlerTaxLoading, setHandlerTaxLoading] = useState(false);
  const goPlusPromiseRef = useRef<Promise<GoPlusClient>>();
  const getGoPlusClient = useMemo(
    () => async () => {
      goPlusPromiseRef.current ??= import('../../../domains/risk/goplus').then(({ GoPlusClient }) => {
        return new GoPlusClient(getEnv().riskApiBaseUrl);
      });
      return goPlusPromiseRef.current;
    },
    [],
  );
  const { risk: tokenInRisk, loading: tokenInRiskLoading } = useTokenRisk({ chainId, token: tokenIn, getClient: getGoPlusClient });
  const { risk: tokenOutRisk, loading: tokenOutRiskLoading } = useTokenRisk({ chainId, token: tokenOut, getClient: getGoPlusClient });
  const [error, setError] = useState('');
  const [quoteBlockingMessage, setQuoteBlockingMessage] = useState('');
  const [payBalance, setPayBalance] = useState<string>();
  const [receiveBalance, setReceiveBalance] = useState<string>();
  const [balanceRefreshKey, setBalanceRefreshKey] = useState(0);
  const [selectorSide, setSelectorSide] = useState<EditedSide | null>(null);
  const tokenSelectionTouchedRef = useRef(false);
  const swapRefreshHandleRef = useRef<RefreshTaskHandle | null>(null);
  const pendingSwapRefreshRunKeyRef = useRef('');
  const balanceDirtyKeyRef = useRef('');
  const readinessPrecheckKeyRef = useRef('');
  const handlerTaxRunKeyRef = useRef('');
  const latestSwapStatusRef = useRef<SwapStatus>('idle');
  const latestSwapAsyncContextRef = useRef<SwapAsyncContext>(
    buildSwapAsyncContext({ quoteKey: '', tokenIn: undefined, tokenOut: undefined, account: undefined }),
  );
  const [internalModeKind, setInternalModeKind] = useState<InternalPoolKind>();
  const [manageOpen, setManageOpen] = useState(false);
  const [manageReturnSide, setManageReturnSide] = useState<EditedSide | null>(null);
  const [tokenSelectionReady, setTokenSelectionReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [riskDialogSide, setRiskDialogSide] = useState<'in' | 'out'>();
  const [routeDetailsOpen, setRouteDetailsOpen] = useState(false);
  const TokenSelector = useLazyComponent(selectorSide !== null, loadTokenSelector);
  const ManageTokensDialog = useLazyComponent(manageOpen, loadManageTokensDialog);
  const SwapSettingsDialog = useLazyComponent(settingsOpen, loadSwapSettingsDialog);
  const SwapChartDialog = useLazyComponent(chartOpen, loadSwapChartDialog);
  const TokenRiskDialog = useLazyComponent(Boolean(riskDialogSide), loadTokenRiskDialog);
  const RouteFiAdvancedRouteDialog = useLazyComponent(routeDetailsOpen, loadRouteFiAdvancedRouteDialog);
  const gasSettings = useGasSpeedSettings({ chainId, wallet });
  const batchSettings = useBatchSettings({ wallet });
  const fastSwapSettings = useFastSwapSettings();
  const routeFiExecutionMode: RouteFiExecutionMode = fastSwapSettings.fastSwapEnabled ? 'fast-swap' : 'fixed-route';
  latestSwapAsyncContextRef.current = buildSwapAsyncContext({
    quoteKey: currentQuoteKey,
    tokenIn,
    tokenOut,
    account: wallet?.account,
  });
  latestSwapStatusRef.current = status;

  const customTokens = useMemo(() => getCustomTokens(chainId), [chainId, tokens.length]);
  const activeAmount = editedSide === 'pay' ? payAmount : receiveAmount;
  const activeAmountRef = useRef(activeAmount);
  activeAmountRef.current = activeAmount;
  const pendingQuoteEstimateAmount = editedSide === 'pay' ? receiveAmount : payAmount;
  const pendingQuoteEstimateToken = editedSide === 'pay' ? tokenOut : tokenIn;
  const hasPendingQuoteEstimate =
    status === 'previewLoading' && hasPositiveDisplayAmount(pendingQuoteEstimateAmount, pendingQuoteEstimateToken);
  const isPreviewFresh = Boolean(
    preview &&
      previewKey &&
      previewKey === currentQuoteKey &&
      executablePreviewKey === currentQuoteKey &&
      status !== 'previewLoading',
  );
  const hasActiveAmount = Boolean(activeAmount && Number(activeAmount) > 0);
  const quoteDisplay = deriveQuoteDisplayState({
    hasActiveAmount,
    hasPreview: Boolean(preview),
    hasEstimate: estimatedQuoteActive,
    isPreviewExecutable: isPreviewFresh,
    isLoading: status === 'previewLoading',
    hasError: Boolean(error || quoteBlockingMessage),
  });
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
  const pollingQuoteContext = useMemo(() => {
    if (!tokenIn || !tokenOut || !hasActiveAmount) return undefined;
    const quoteSide = quoteSideFromEditedSide(editedSide);
    return {
      chainId,
      inputToken: tokenIn,
      outputToken: tokenOut,
      payAmount,
      receiveAmount,
      quoteSide: toSourceQuoteSide(quoteSide),
      slippageBps,
      feeMode: 'FROM_INPUT' as const,
      feeConfigVersion: getChain(chainId).feeConfigVersion,
      account: wallet?.account,
    };
  }, [chainId, editedSide, hasActiveAmount, payAmount, receiveAmount, slippageBps, tokenIn, tokenOut, wallet?.account]);
  const quotePollingSubmitting =
    status === 'finalLoading' ||
    status === 'approveReady' ||
    status === 'approving' ||
    status === 'readyToSwap' ||
    status === 'batchSubmitting' ||
    status === 'swapSubmitting';
  const readinessPrecheckKey = useMemo(() => {
    if (!wallet || !tokenIn || !tokenOut || !quoteResult || quoteResult.sourceId === 'native-wrap') return '';
    if (!isPreviewFresh || batchSettings.gasSavingEnabled || status !== 'previewReady') return '';
    if (quoteResult.requestKey !== currentQuoteKey) return '';
    const approvalAmount =
      quoteResult.inputAmount ??
      quoteResult.preview?.requiredAmountIn ??
      quoteResult.preview?.maxAmountIn ??
      '';
    return [
      chainId,
      currentQuoteKey,
      tokenIn.address.toLowerCase(),
      tokenOut.address.toLowerCase(),
      quoteResult.sourceId,
      wallet.account.toLowerCase(),
      routeFiExecutionMode,
      approvalAmount,
    ].join(':');
  }, [
    batchSettings.gasSavingEnabled,
    chainId,
    currentQuoteKey,
    isPreviewFresh,
    quoteResult,
    routeFiExecutionMode,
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
  const pricePollIntervalMs = hasActiveAmount ? PRICE_ACTIVE_POLL_INTERVAL_MS : PRICE_IDLE_POLL_INTERVAL_MS;
  // Flap 当前只支持 swapExactInput，不开放 exactOut；命中 Flap 时直接锁定下方接收输入框。
  const receiveInputReadonly = internalModeKind === 'flap' || quoteResult?.sourceId === 'flap';
  const displayQuoteResult = selectDisplayQuoteResult({
    hasActiveAmount,
    quoteResult,
    seedQuoteResult,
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
  const displayPreview = hasActiveAmount ? preview : undefined;
  const showSwapDetails = hasActiveAmount || Boolean(seedQuoteResult?.internalDetails);
  const QuoteDetails = useLazyComponent(showSwapDetails, loadQuoteDetails);
  const routeDetailsRoute = getRouteFiRouteFromQuoteResult(displayQuoteResult);
  const nativeWrapPair =
    displayQuoteResult?.sourceId === 'native-wrap' && tokenIn && tokenOut
      ? getNativeWrapPair(chainId, tokenIn, tokenOut)
      : undefined;
  const submitText = nativeWrapSubmitText(nativeWrapPair, tokenIn);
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
  const selectionTaxExpectedOutKey = useMemo(
    () =>
      selectionTaxTokens.length
        ? `${chainId}:${selectionTaxTokens.map((token) => token.address.toLowerCase()).sort().join(',')}`
        : '',
    [chainId, selectionTaxTokens],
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
    balanceDirtyKey,
    chainId,
    currentQuoteKey,
    displayQuoteResult,
    estimatedQuoteActive,
    hasActiveAmount,
    internalModeInitKey,
    internalModeInitState,
    isPreviewFresh,
    knownPricePoolKinds,
    pollingQuoteContext,
    previewKey,
    quotePollingSubmitting,
    quoteRegistry,
    quoteResult,
    readinessPrecheckKey,
    routeFiExecutionMode,
    selectionPoolKinds,
    status,
    tokenIn,
    tokenOut,
    tokenPriceKey,
    wallet,
    balanceDirtyKeyRef,
    latestSwapAsyncContextRef,
    latestSwapStatusRef,
    pendingSwapRefreshRunKeyRef,
    readinessPrecheckKeyRef,
    swapRefreshHandleRef,
    buildFinalQuoteForSource,
    setCurrentQuoteKey,
    setError,
    setEstimatedQuoteActive,
    setExecutablePreviewKey,
    setFinalQuote,
    setInternalModeKind,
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
    setReceiveAmount,
    setReceiveBalance,
    setStatus,
  });

  useEffect(() => {
    if (!hasActiveAmount || !isPreviewFresh || !quoteResult || quoteResult.requestKey !== currentQuoteKey || !tokenIn || !tokenOut) {
      handlerTaxRunKeyRef.current = '';
      setHandlerTaxLoading(false);
      setHandlerTaxDetails(null);
      return undefined;
    }
    if (quoteResult.sourceId !== 'routefi') {
      handlerTaxRunKeyRef.current = '';
      setHandlerTaxLoading(false);
      setHandlerTaxDetails(null);
      return undefined;
    }

    const routeFiTargets = [tokenIn, tokenOut].filter(
      (token, index, tokens): token is Token =>
        Boolean(token) &&
        !isCommonToken(token) &&
        !isHandlerTaxExcludedToken(token) &&
        tokens.findIndex((item) => item?.address.toLowerCase() === token.address.toLowerCase()) === index,
    );
    const taxExpectedOutReady = selectionTaxExpectedOutReadyKey === selectionTaxExpectedOutKey;
    if (routeFiTargets.length && !taxExpectedOutReady) {
      handlerTaxRunKeyRef.current = '';
      setHandlerTaxLoading(false);
      return undefined;
    }

    const taxRunKey = [
      chainId,
      wallet?.account?.toLowerCase() ?? '',
      tokenIn.address.toLowerCase(),
      tokenOut.address.toLowerCase(),
      routeFiTargets.map((token) => token.address.toLowerCase()).sort().join(','),
      taxExpectedOutReady ? selectionTaxExpectedOutKey : 'common-only',
    ].join(':');
    if (handlerTaxRunKeyRef.current === taxRunKey) return undefined;

    let cancelled = false;
    handlerTaxRunKeyRef.current = taxRunKey;
    setHandlerTaxLoading(true);
    const loadBatchTax = () =>
      routeFiTargets.length
        ? simulateHandlerTokenTaxes({
            chainId,
            tokenIn,
            tokenOut,
            targetTokens: routeFiTargets,
            account: wallet?.account,
            buyExpectedOutByToken:
              selectionTaxExpectedOutReadyKey === selectionTaxExpectedOutKey ? selectionTaxExpectedOutByToken : undefined,
          })
        : Promise.resolve<Record<string, HandlerTaxResult>>({});

    const resolveTokenTax = (token: Token, batchTaxPromise: Promise<Record<string, HandlerTaxResult>>): Promise<HandlerTaxResult> => {
      const address = token.address.toLowerCase();
      if (isCommonToken(token)) return Promise.resolve(commonTokenTaxResult());
      if (isHandlerTaxExcludedToken(token)) return Promise.resolve(unavailableHandlerTaxResult());
      return batchTaxPromise.then((result) => result[address] ?? unavailableHandlerTaxResult());
    };

    // 测税是展示参考；等待正式 RouteFi quote 稳定后，对上下币各取一次税，再展示综合损耗。
    const timeout = window.setTimeout(() => {
      const batchTaxPromise = loadBatchTax();
      void Promise.all([resolveTokenTax(tokenIn, batchTaxPromise), resolveTokenTax(tokenOut, batchTaxPromise)])
        .then(([tokenInTax, tokenOutTax]) => {
          if (cancelled) return;
          setHandlerTaxDetails(combinePairTax({ tokenInTax, tokenOutTax }));
        })
        .catch(() => {
          if (cancelled) return;
          setHandlerTaxDetails({
            status: 'failed',
            buyTaxBps: null,
            sellTaxBps: null,
            transferTaxBps: null,
            failedStage: 0,
            statusBits: 0,
          });
        })
        .finally(() => {
          if (!cancelled) setHandlerTaxLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [
    chainId,
    currentQuoteKey,
    hasActiveAmount,
    isPreviewFresh,
    quoteResult,
    selectionTaxExpectedOutByToken,
    selectionTaxExpectedOutKey,
    selectionTaxExpectedOutReadyKey,
    tokenIn,
    tokenOut,
    wallet?.account,
  ]);

  function updateSlippageBps(bps: number): void {
    const nextBps = clampSlippageBps(bps);
    clearQuoteBlockingMessage();
    setSlippageBps(nextBps);
    storeSlippageBps(nextBps);
  }

  function updateFastSwapEnabled(enabled: boolean): void {
    fastSwapSettings.onFastSwapChange(enabled);
    // 切换执行模式后旧 calldata 已不可信，必须重新构造 final quote。
    setFinalQuote(undefined);
    if (quoteResult?.sourceId === 'routefi' && (status === 'approveReady' || status === 'readyToSwap')) {
      setStatus('previewReady');
    }
  }

  function clearQuoteBlockingMessage(): void {
    setQuoteBlockingMessage('');
  }

  function currentGasOverrides() {
    return resolveGasSpeedOverrides({
      chainId,
      selectedGasSpeed: gasSettings.selectedGasSpeed,
      defaultGasPriceWei: gasSettings.defaultGasPriceWei,
    });
  }

  function markSwapSubmittedSuccess(activeWallet: WalletState, swapHash?: `0x${string}`, notificationId?: string) {
    // 交易已提交后清掉本次输入和旧报价，避免用户误以为还能按旧结果再次提交。
    clearQuoteBlockingMessage();
    setPayAmount('');
    setReceiveAmount('');
    setEditedSide('pay');
    setPreview(undefined);
    setQuoteResult(undefined);
    setLastInternalQuoteResult(undefined);
    setPreviewKey('');
    setExecutablePreviewKey('');
    setCurrentQuoteKey('');
    setQuoteRate(undefined);
    setEstimatedQuoteActive(false);
    setFinalQuote(undefined);
    setStatus('idle');
    triggerPostTxRefresh(activeWallet, swapHash, notificationId);
  }

  useEffect(() => {
    let ignore = false;
    tokenSelectionTouchedRef.current = false;
    const initialTokens = initialTokenList(chainId);
    const selected = resolveStoredTokenSelection(chainId, initialTokens);
    setTokens(initialTokens);
    setTokenIn(selected.tokenIn);
    setTokenOut(selected.tokenOut);
    setTokenSelectionReady(true);
    loadTokenList(chainId).then((merged) => {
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
    });
    return () => {
      ignore = true;
    };
  }, [chainId]);

  useEffect(() => {
    if (!tokenSelectionReady) return;
    if (!tokenIn || !tokenOut) return;
    if (tokenIn.chainId !== chainId || tokenOut.chainId !== chainId) return;
    storeTokenSelection(chainId, tokenIn, tokenOut);
  }, [chainId, tokenIn, tokenOut, tokenSelectionReady]);

  useEffect(() => {
    setSeedQuoteResult(undefined);
  }, [chainId, tokenIn?.address, tokenOut?.address, activeAmount, slippageBps]);

  useEffect(() => {
    setLastInternalQuoteResult(undefined);
  }, [chainId, tokenIn?.address, tokenOut?.address]);

  useSelectionOrchestratorEffect({
    chainId,
    tokenIn,
    tokenOut,
    owner: wallet?.account,
    tokenSelectionReady,
    selectionPoolTypeKey,
    selectionTaxExpectedOutKey,
    balanceDirtyKey,
    slippageBps,
    activeAmountRef,
    balanceDirtyKeyRef,
    setActiveSwapMode,
    setActiveInternalMatch,
    setInternalModeInitState,
    setInternalModeKind,
    setSelectionPoolKinds,
    setSelectionPoolKindReadyKey,
    setSelectionTaxExpectedOutByToken,
    setSelectionTaxExpectedOutReadyKey,
    setError,
    setPayBalance,
    setReceiveBalance,
    setQuoteRate,
    setSeedQuoteResult,
  });

  useEffect(() => {
    if (!internalModeInitKey || !activeInternalMatch || !isInternalSwapMode(activeSwapMode) || !tokenIn || !tokenOut) {
      if (!isInternalSwapMode(activeSwapMode)) setInternalModeInitState(undefined);
      return undefined;
    }

    let cancelled = false;
    setInternalModeInitState(undefined);
    const mode = activeSwapMode;
    const match = activeInternalMatch;

    const runInternalInit = async () => {
      try {
        const loadedMode = await loadInternalMode(mode);
        if (cancelled) return;
        const plan = loadedMode.kind === 'fourmeme'
          ? loadedMode.module.buildFourMemeInitPlan({
              chainId,
              match,
              owner: wallet?.account,
              inputTokenAddress: tokenIn.address,
            })
          : loadedMode.kind === 'flap'
            ? loadedMode.module.buildFlapInitPlan({
                chainId,
                match,
                owner: wallet?.account,
                inputTokenAddress: tokenIn.address,
              })
            : loadedMode.module.buildOpenFourInitPlan({
                chainId,
                match,
                owner: wallet?.account,
                inputTokenAddress: tokenIn.address,
              });
        const init = await executeAggregateReadPlan({
          chainId,
          source: `${mode}:init`,
          plan,
        });
        if (cancelled) return;
        let flapQuoteTokenAddress: Address | undefined;
        let openFourRuntime: OpenFourRuntime | undefined;
        let actualRaisedAddress: Address | undefined;
        if (mode === 'fourmeme') {
          const tokenInfo = init.values['fourmeme.tokenInfo'] as readonly unknown[] | undefined;
          actualRaisedAddress = tokenInfo?.[1] as Address | undefined;
        }
        if (loadedMode.kind === 'flap') {
          flapQuoteTokenAddress = loadedMode.module.getFlapQuoteTokenAddressFromValue({
            match,
            value: init.values['flap.getTokenV7'],
          });
          actualRaisedAddress = flapQuoteTokenAddress;
        }
        if (loadedMode.kind === 'openfour') {
          const openFour = loadedMode.module.buildOpenFourInitContextFromAggregate(init.values);
          if (!openFour.runtime?.exists || !openFour.runtime.quoteAsset) throw new Error(t('swap.openfourNotMatched'));
          openFourRuntime = openFour.runtime;
          actualRaisedAddress = openFour.runtime.quoteAsset;
        }

        const selectedRaisedToken = match.isSell ? tokenOut : tokenIn;
        if (actualRaisedAddress && !internalRaisedMatches(chainId, actualRaisedAddress, selectedRaisedToken)) {
          const displayedRaisedAddress = resolveDisplayedInternalRaisedAddress(chainId, actualRaisedAddress, selectedRaisedToken);
          const raisedToken = displayedRaisedAddress
            ? await resolveRaisedToken(chainId, mode, displayedRaisedAddress, tokens)
            : undefined;
          if (!cancelled && raisedToken) {
            resetQuoteAfterTokenChange();
            setTokens((current) =>
              current.some((token) => sameTokenAddress(token.address, raisedToken.address)) ? current : [...current, raisedToken],
            );
            if (match.isSell) setTokenOut(raisedToken);
            else setTokenIn(raisedToken);
            return;
          }
        }

        const normalizedMatch: InternalPoolMatch = {
          ...match,
          raisedTokenAddress: resolveDisplayedInternalRaisedAddress(chainId, actualRaisedAddress, selectedRaisedToken) ?? match.raisedTokenAddress,
        };
        writeInternalInitAllowance({
          chainId,
          mode,
          token: tokenIn,
          owner: wallet?.account,
          resultItems: init.items,
          values: init.values,
        });

        const nextState: InternalModeInitState = { key: internalModeInitKey, match: normalizedMatch };
        if (mode === 'flap') nextState.flapQuoteTokenAddress = flapQuoteTokenAddress;
        if (mode === 'openfour') nextState.openFourRuntime = openFourRuntime;
        if (
          activeInternalMatch?.kind !== normalizedMatch.kind ||
          !sameTokenAddress(activeInternalMatch?.mainTokenAddress, normalizedMatch.mainTokenAddress) ||
          !sameTokenAddress(activeInternalMatch?.raisedTokenAddress, normalizedMatch.raisedTokenAddress) ||
          activeInternalMatch?.isSell !== normalizedMatch.isSell
        ) {
          setActiveInternalMatch(normalizedMatch);
        }
        setInternalModeInitState(nextState);
        if (activeAmountRef.current && swapRefreshHandleRef.current) {
          swapRefreshHandleRef.current.runNow();
        }
      } catch (initError) {
        if (cancelled) return;
        setInternalModeInitState(undefined);
        setQuoteBlockingMessage(friendlyError(initError));
        setStatus('quoteUnavailable');
      }
    };

    void runInternalInit();
    return () => {
      cancelled = true;
    };
  }, [
    activeInternalMatch,
    activeSwapMode,
    chainId,
    internalModeInitKey,
    tokenIn,
    tokenOut,
    tokens,
    wallet?.account,
  ]);

  useEffect(() => {
    setFinalQuote(undefined);
    // 清理旧 finalQuote 时同步释放主动授权预检 key；内盘模式切换重报价后需要允许同 key 重新预检。
    readinessPrecheckKeyRef.current = '';
    setExecutablePreviewKey('');
    setError('');
    clearQuoteBlockingMessage();
    setQuoteResult(undefined);

    if (!tokenIn || !tokenOut) {
      pendingSwapRefreshRunKeyRef.current = '';
      return;
    }
    if (internalModeKind === 'flap' && editedSide === 'receive') {
      setStatus('idle');
      setPreview(undefined);
      setReceiveAmount('');
      setEstimatedQuoteActive(false);
      pendingSwapRefreshRunKeyRef.current = '';
      return;
    }
    if (!activeAmount || Number(activeAmount) <= 0) {
      setStatus('idle');
      setPreview(undefined);
      setQuoteResult(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setExecutablePreviewKey('');
      setEstimatedQuoteActive(false);
      pendingSwapRefreshRunKeyRef.current = '';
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
        slippageBps,
        feeMode: 'FROM_INPUT',
        feeConfigVersion: getChain(chainId).feeConfigVersion,
      });
    } catch {
      setStatus('idle');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setExecutablePreviewKey('');
      setEstimatedQuoteActive(false);
      pendingSwapRefreshRunKeyRef.current = '';
      return;
    }
    const quoteKey = buildQuoteCacheKey(request);
    setCurrentQuoteKey(quoteKey);

    let cancelled = false;
    setStatus('previewLoading');
    const cachedPreview = getCachedPreview(quoteKey);
    if (cachedPreview) {
      setPreview(cachedPreview);
      setPreviewKey(quoteKey);
      if (quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(cachedPreview, tokenOut));
      else setPayAmount(previewInput(cachedPreview, tokenIn));
    }
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      const handle = swapRefreshHandleRef.current;
      if (handle) {
        handle.runNow();
        return;
      }
      // 极端情况下 effect 注册顺序晚于 debounce，到任务注册后补跑同一个 quote key。
      pendingSwapRefreshRunKeyRef.current = quoteKey;
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (pendingSwapRefreshRunKeyRef.current === quoteKey) pendingSwapRefreshRunKeyRef.current = '';
    };
  }, [chainId, tokenIn, tokenOut, activeAmount, editedSide, slippageBps, internalModeKind]);

  // 复用当前表单状态生成预览请求，提交前刷新真实报价时也走同一套参数。
  const buildCurrentPreviewRequest = (user?: `0x${string}`) => {
    if (!tokenIn || !tokenOut) throw new Error(t('swap.selectTradeTokenFirst'));
    return buildPreviewRequest({
      chainId,
      tokenIn,
      tokenOut,
      payAmount,
      receiveAmount,
      quoteSide: quoteSideFromEditedSide(editedSide),
      slippageBps,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: getChain(chainId).feeConfigVersion,
      user,
    });
  };

  // 乐观估算只能用于展示；真正提交前必须静默刷新一次可执行预览报价。
  const refreshExecutablePreview = async (user?: `0x${string}`) => {
    const request = buildCurrentPreviewRequest(user);
    if (!tokenIn || !tokenOut) throw new Error(t('swap.selectTradeTokenFirst'));
    const quoteKey = buildQuoteCacheKey(request);
    const quoteResult = await requestQuoteFromRegistry(
      quoteRegistry,
      {
        chainId,
        account: user,
        inputToken: tokenIn,
        outputToken: tokenOut,
        payAmount,
        receiveAmount,
        quoteSide: toSourceQuoteSide(request.quoteSide),
        slippageBps,
        feeMode: 'FROM_INPUT',
        feeConfigVersion: getChain(chainId).feeConfigVersion,
      },
      { requestKey: quoteKey },
    );
    const nextPreview = quoteResult.preview;
    if (!nextPreview) throw new Error(t('swap.noPreviewQuote'));
    setCachedPreview(quoteKey, nextPreview);
    setPreview(nextPreview);
    setQuoteResult(quoteResult);
    setLastInternalQuoteResult(quoteResult.internalDetails ? quoteResult : undefined);
    setInternalModeKind(quoteResult.internalDetails?.kind);
    setPreviewKey(quoteKey);
    setExecutablePreviewKey(quoteKey);
    setCurrentQuoteKey(quoteKey);
    setEstimatedQuoteActive(false);
    const nextRate = buildQuoteRate(request, nextPreview, 'confirmed');
    if (nextRate) setQuoteRate(nextRate);
    if (request.quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(nextPreview, tokenOut));
    else setPayAmount(previewInput(nextPreview, tokenIn));
    setStatus(resolveQuoteReadyStatus(quoteResult));
    return { request, preview: nextPreview, quoteResult };
  };

  const submit = async () => {
    setError('');
    if (!wallet) {
      try {
        await props.connectWallet();
      } catch (connectError) {
        setError(formatOnChainError(connectError, t('swap.connectWalletFailed')));
      }
      return;
    }
    try {
      let activeWallet = wallet;
      if (wallet.chainId !== chainId) {
        await switchWalletChain(wallet.provider, chainId);
        activeWallet = { ...wallet, chainId };
        props.onWalletChange(activeWallet);
      }
      if (!hasActiveAmount) {
        setError(t('swap.inputAmountRequired'));
        return;
      }
      if (quoteBlockingMessage) {
        return;
      }

      const recordSubmittedTrade = (swapHash: `0x${string}`) => {
        const submittedNativeWrapPair =
          quoteResult?.sourceId === 'native-wrap' && tokenIn && tokenOut
            ? getNativeWrapPair(chainId, tokenIn, tokenOut)
            : undefined;
        const title = submittedNativeWrapPair ? nativeWrapTxTitle(submittedNativeWrapPair) : t('txToast.swapTitle');
        const routeLabel = submittedNativeWrapPair
          ? nativeWrapRouteFallback(submittedNativeWrapPair)
          : preview?.route?.label ?? preview?.route?.protocols?.join(', ');
        setStatus('previewReady');
        const notification = notifyTxSubmitted({
          chainId,
          title,
          description: routeLabel,
          txHash: swapHash,
        });
        props.onTradeRecorded?.({
          id: `${Date.now()}-${swapHash}`,
          chainId,
          wallet: activeWallet.account,
          type: submittedNativeWrapPair?.direction ?? 'swap',
          status: 'submitted',
          title,
          tokenInSymbol: tokenIn?.symbol ?? '',
          tokenOutSymbol: tokenOut?.symbol ?? '',
          amountIn: payAmount,
          amountOut: receiveAmount,
          routeLabel,
          txHash: swapHash,
          riskSeverity: tokenOutRisk?.severity,
          createdAt: Date.now(),
        });
        markSwapSubmittedSuccess(activeWallet, swapHash, notification.id);
      };

      if (status === 'approveReady' && finalQuote) {
        const approveContext = buildSwapAsyncContext({
          quoteKey: currentQuoteKey,
          tokenIn,
          tokenOut,
          account: activeWallet.account,
        });
        setStatus('approving');
        const { submitApproveTx } = await import('../../../domains/wallet/transactions');
        const approveHash = await submitApproveTx(activeWallet, finalQuote, undefined, { gasOverrides: currentGasOverrides() });
        if (approveHash) {
          const title = t('txToast.approveTitle');
          notifyTx({
            chainId,
            title,
            txHash: approveHash,
            status: 'success',
          });
          props.onTradeRecorded?.({
            id: `${Date.now()}-${approveHash}`,
            chainId,
            wallet: activeWallet.account,
            type: 'approve',
            status: 'submitted',
            title,
            txHash: approveHash,
            createdAt: Date.now(),
          });
        }
        if (!sameSwapAsyncContext(approveContext, latestSwapAsyncContextRef.current)) {
          // 用户在 approve 等待期间切换了金额/代币/钱包，旧授权结果不能覆盖新的报价状态。
          return;
        }
        writeApprovedAllowanceFromTx({
          chainId,
          owner: activeWallet.account,
          approveTx: finalQuote.approveTx,
        });
        const { approveTx: _approvedTx, ...approvedFinalQuote } = finalQuote;
        let nextFinalQuote: FinalQuote = { ...approvedFinalQuote, needApprove: false };
        if (quoteResult && tokenIn && tokenOut) {
          try {
            const recheckedFinalQuote = await buildFinalQuoteForSource({
              chainId,
              quote: quoteResult,
              inputToken: tokenIn,
              outputToken: tokenOut,
              account: activeWallet.account,
              routeFiExecutionMode,
            });
            if (recheckedFinalQuote && !recheckedFinalQuote.needApprove) {
              nextFinalQuote = recheckedFinalQuote;
            }
          } catch {
            // approve receipt 已确认；allowance 复查失败时沿用去掉 approve 的 swapTx，避免要求用户重复授权。
          }
        }
        if (!sameSwapAsyncContext(approveContext, latestSwapAsyncContextRef.current)) {
          // allowance 复查期间也可能发生输入变化，写回前必须再校验一次上下文。
          return;
        }
        setFinalQuote(nextFinalQuote);
        setStatus('readyToSwap');
        return;
      }

      if (status === 'readyToSwap' && finalQuote) {
        setStatus('swapSubmitting');
        const { submitSwapTx } = await import('../../../domains/wallet/transactions');
        const swapHash = await submitSwapTx(activeWallet, finalQuote, { gasOverrides: currentGasOverrides() });
        recordSubmittedTrade(swapHash);
        return;
      }

      setStatus('finalLoading');
      const refreshed = isPreviewFresh
        ? { request: buildCurrentPreviewRequest(activeWallet.account), preview: preview as PreviewQuote, quoteResult }
        : await refreshExecutablePreview(activeWallet.account);
      if (!refreshed.quoteResult) throw new Error(t('swap.noPreviewQuote'));
      let nextFinal = finalQuote;
      if (!nextFinal) {
        nextFinal = await buildFinalQuoteForSource({
          chainId,
          quote: refreshed.quoteResult as QuoteResult,
          inputToken: tokenIn as Token,
          outputToken: tokenOut as Token,
          account: activeWallet.account,
          routeFiExecutionMode,
        });
      }
      if (!nextFinal) throw new Error(t('swap.noPreviewQuote'));
      const resolvedFinalQuote = nextFinal;
      setFinalQuote(resolvedFinalQuote);

      if (resolvedFinalQuote.needApprove) {
        if (batchSettings.gasSavingEnabled) {
          const batchSupported = await supportsAtomicBatch(activeWallet);
          if (batchSupported) {
            setStatus('batchSubmitting');
            const { submitBatchedFinalQuote } = await import('../../../domains/wallet/transactions');
            const result = await submitBatchedFinalQuote(activeWallet, resolvedFinalQuote, { gasOverrides: currentGasOverrides() });
            if (result.swapHash) recordSubmittedTrade(result.swapHash);
            else {
              const title = t('txToast.batchTitle');
              notifyTxSubmitted({
                chainId,
                title,
                description: result.batchId,
              });
              props.onTradeRecorded?.({
                id: `${Date.now()}-${result.batchId}`,
                chainId,
                wallet: activeWallet.account,
                type: 'batch',
                status: 'submitted',
                title,
                description: result.batchId,
                createdAt: Date.now(),
              });
              markSwapSubmittedSuccess(activeWallet, result.swapHash);
            }
            return;
          }
        }
        setStatus('approveReady');
        return;
      }

      setStatus('swapSubmitting');
      const { submitSwapTx } = await import('../../../domains/wallet/transactions');
      const swapHash = await submitSwapTx(activeWallet, resolvedFinalQuote, { gasOverrides: currentGasOverrides() });
      recordSubmittedTrade(swapHash);
    } catch (submitError) {
      const message = friendlyError(submitError);
      setStatus('error');
      setError(message);
      notifyTx({
        chainId,
        title: t('txToast.failedTitle'),
        description: message,
        status: 'failed',
      });
    }
  };

  function resetQuoteAfterTokenChange() {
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

  const selectToken = (token: Token) => {
    const side = selectorSide;
    tokenSelectionTouchedRef.current = true;
    const wasInternalMode = Boolean(internalModeKind || quoteResult?.internalDetails);
    resetQuoteAfterTokenChange();
    if (wasInternalMode) {
      const oppositeToken = resolveDefaultOppositeToken(chainId, side ?? 'pay', token, tokens);
      setPayAmount('');
      setReceiveAmount('');
      setEditedSide('pay');
      if (side === 'pay') {
        setTokenIn(token);
        if (oppositeToken) setTokenOut(oppositeToken);
      }
      if (side === 'receive') {
        if (oppositeToken) setTokenIn(oppositeToken);
        setTokenOut(token);
      }
    } else {
      if (side === 'pay') {
        const nextPair = applyTokenPairSelection({ first: tokenIn, second: tokenOut }, 'first', token);
        setTokenIn(nextPair.first);
        setTokenOut(nextPair.second);
      }
      if (side === 'receive') {
        const nextPair = applyTokenPairSelection({ first: tokenIn, second: tokenOut }, 'second', token);
        setTokenIn(nextPair.first);
        setTokenOut(nextPair.second);
      }
    }
    setSelectorSide(null);
  };

  const importToken = (token: Token) => {
    const next = saveCustomToken(token);
    setTokens(buildTokenRegistry(chainId, tokens.filter((item) => !item.imported), next).tokens);
  };

  const refreshTokensAfterCustomChange = (nextCustomTokens: Token[]) => {
    const baseTokens = tokens.filter((token) => !token.imported);
    setTokens(buildTokenRegistry(chainId, baseTokens.length ? baseTokens : fallbackTokens(chainId), nextCustomTokens).tokens);
  };

  const removeToken = (token: Token) => {
    const next = removeCustomToken(chainId, token.address);
    refreshTokensAfterCustomChange(next);
  };

  const clearTokens = () => {
    clearCustomTokens(chainId);
    // 清空自定义代币后保留后端代币列表，避免管理动作意外回退到最小 fallback 列表。
    refreshTokensAfterCustomChange([]);
  };

  const switchTokens = () => {
    tokenSelectionTouchedRef.current = true;
    clearQuoteBlockingMessage();
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setPayAmount(tokenOut ? limitDecimalPlaces(receiveAmount, tokenOut.decimals) : receiveAmount);
    setReceiveAmount(tokenIn ? limitDecimalPlaces(payAmount, tokenIn.decimals) : payAmount);
  };

  const quickAmount = (percent: number) => {
    if (!payBalance || Number(payBalance) <= 0) return;
    const next = tokenIn ? percentDecimalAmount(payBalance, tokenIn.decimals, percent) : payBalance;
    setEditedSide('pay');
    clearQuoteBlockingMessage();
    setPayAmount(next);
    applyLocalEstimate('pay', next);
  };

  const applyLocalEstimate = (side: EditedSide, value: string) => {
    if (!tokenIn || !tokenOut || !quoteRate) {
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
        const displayOut = routeFiDisplayAmount(estimatedOut, quoteRate.quoteSource, 'receive');
        setReceiveAmount(
          displayOut ? limitDecimalPlaces(unitsToDecimal(displayOut, tokenOut.decimals), tokenOut.decimals) : '',
        );
      } else {
        const amountOutUnits = decimalToUnits(value, tokenOut.decimals);
        const estimatedIn = estimateAmountIn(amountOutUnits, quoteRate);
        const displayIn = routeFiDisplayAmount(estimatedIn, quoteRate.quoteSource, 'pay');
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
  };

  return (
    <>
      <section class="swap-layout">
        <SwapPanel
          chainId={chainId}
          tokenIn={tokenIn}
          tokenOut={tokenOut}
          payAmount={payAmount}
          receiveAmount={receiveAmount}
          payBalance={payBalance}
          receiveBalance={receiveBalance}
          walletConnected={Boolean(wallet)}
          payLoading={(quoteDisplay.showInputSpinner || quotePollingActive) && editedSide === 'receive'}
          receiveLoading={(quoteDisplay.showInputSpinner || quotePollingActive) && editedSide === 'pay'}
          receiveReadonly={receiveInputReadonly}
          submitText={submitText}
          status={status}
          error={quoteBlockingMessage ? '' : error}
          quoteBlockingMessage={quoteBlockingMessage}
          // preview 刷新中若已有非 0 本地估算，主按钮保持原提交流程。
          hasPendingQuoteEstimate={hasPendingQuoteEstimate}
          valuation={valuation}
          tokenInRisk={tokenInRisk}
          tokenOutRisk={tokenOutRisk}
          tokenInRiskLoading={tokenInRiskLoading}
          tokenOutRiskLoading={tokenOutRiskLoading}
          onOpenChart={() => setChartOpen(true)}
          onOpenHistory={props.onOpenHistory}
          onOpenRisk={(side) => setRiskDialogSide(side)}
          onPayAmount={(value) => {
            setEditedSide('pay');
            clearQuoteBlockingMessage();
            const next = tokenIn ? limitDecimalPlaces(value, tokenIn.decimals) : value;
            setPayAmount(next);
            applyLocalEstimate('pay', next);
          }}
          onReceiveAmount={(value) => {
            if (receiveInputReadonly) return;
            setEditedSide('receive');
            clearQuoteBlockingMessage();
            const next = tokenOut ? limitDecimalPlaces(value, tokenOut.decimals) : value;
            setReceiveAmount(next);
            applyLocalEstimate('receive', next);
          }}
          onSelectPayToken={() => setSelectorSide('pay')}
          onSelectReceiveToken={() => setSelectorSide('receive')}
          onSwitchTokens={switchTokens}
          onSettings={() => setSettingsOpen(true)}
          onQuickAmount={quickAmount}
          onSubmit={submit}
          showDetails={showSwapDetails}
          details={
            QuoteDetails ? (
              <QuoteDetails
                preview={displayPreview}
                tokenIn={tokenIn}
                tokenOut={tokenOut}
                tokens={tokens}
                chainId={chainId}
                prices={prices}
                quoteResult={displayQuoteResult}
                priceRefreshIntervalMs={pricePollIntervalMs}
                priceRefreshKey={priceRefreshKey}
                slippageBps={slippageBps}
                internalDetails={displayQuoteResult?.internalDetails}
                taxDetails={handlerTaxDetails}
                taxLoading={handlerTaxLoading}
                onEditSlippage={() => setSettingsOpen(true)}
                onOpenRouteDetails={routeDetailsRoute ? () => setRouteDetailsOpen(true) : undefined}
              />
            ) : null
          }
        />
      </section>
      {TokenSelector ? (
        <TokenSelector
          title={selectorSide === 'pay' ? t('tokenSelector.selectPay') : t('tokenSelector.selectReceive')}
          open={selectorSide !== null}
          chainId={chainId}
          walletAccount={wallet?.account}
          selectedToken={selectorSide === 'pay' ? tokenIn : tokenOut}
          tokens={tokens}
          onClose={() => setSelectorSide(null)}
          onSelect={selectToken}
          onImportToken={importToken}
          onManage={() => {
            setManageReturnSide(selectorSide);
            setSelectorSide(null);
            setManageOpen(true);
          }}
        />
      ) : null}
      {ManageTokensDialog ? (
        <ManageTokensDialog
          open={manageOpen}
          tokens={customTokens}
          onClose={() => {
            setManageOpen(false);
            setManageReturnSide(null);
          }}
          onBack={
            manageReturnSide
              ? () => {
                  setManageOpen(false);
                  setSelectorSide(manageReturnSide);
                  setManageReturnSide(null);
                }
              : undefined
          }
          onRemove={removeToken}
          onClear={clearTokens}
        />
      ) : null}
      {SwapSettingsDialog ? (
        <SwapSettingsDialog
          open={settingsOpen}
          themeMode={props.themeMode ?? 'light'}
          slippageBps={slippageBps}
          gasOptions={gasSettings.gasOptions}
          selectedGasSpeed={gasSettings.selectedGasSpeed}
          gasLoading={gasSettings.gasLoading}
          gasSavingEnabled={batchSettings.gasSavingEnabled}
          gasSavingDisabled={batchSettings.gasSavingDisabled}
          gasSavingUnsupported={batchSettings.gasSavingDisabled && !batchSettings.gasSavingChecking}
          fastSwapEnabled={fastSwapSettings.fastSwapEnabled}
          onClose={() => setSettingsOpen(false)}
          onThemeChange={props.onThemeChange ?? (() => undefined)}
          onSlippage={updateSlippageBps}
          onGasSpeedChange={gasSettings.onGasSpeedChange}
          onGasSavingChange={batchSettings.onGasSavingChange}
          onFastSwapChange={updateFastSwapEnabled}
        />
      ) : null}
      {SwapChartDialog ? (
        <SwapChartDialog
          open={chartOpen}
          chainId={chainId}
          preview={preview}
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
      {RouteFiAdvancedRouteDialog && routeDetailsRoute ? (
        <RouteFiAdvancedRouteDialog
          open={routeDetailsOpen}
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

export default SwapPage;
