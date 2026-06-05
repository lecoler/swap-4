import { useEffect, useMemo, useState } from 'preact/hooks';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { getEnv } from '../../config/env';
import { GeckoTerminalClient } from '../../market/geckoterminal';
import { calculateUsdValuation, type ValuationResult } from '../../market/usd-valuation';
import type { TradeRecord } from '../../history/trade-history';
import { GoPlusClient } from '../../risk/goplus';
import { t } from '../../i18n';
import { buildRiskCacheKey, getCachedRisk, setCachedRisk } from '../../risk/risk-cache';
import { summarizeTokenRisk, type TokenRiskSummary } from '../../risk/token-risk';
import { RouteFiClient } from '../../routefi/client';
import { friendlyError } from '../../routefi/errors';
import type { FinalQuote, PreviewQuote, Token } from '../../routefi/types';
import { createDefaultQuoteSourceRegistry } from '../../quotes/default-quote-source-registry';
import type { QuoteSide as SourceQuoteSide } from '../../quotes/quote-source';
import { requestQuoteFromRegistry } from '../../quotes/quote-polling';
import { decimalToUnits, limitDecimalPlaces, unitsToDecimal } from '../../swap/amount';
import { buildQuoteCacheKey, getCachedPreview, setCachedPreview } from '../../swap/quote-cache';
import { deriveQuoteDisplayState } from '../../swap/quote-display';
import {
  buildQuoteRate,
  estimateAmountIn,
  estimateAmountOut,
  isQuoteRateUsable,
  type QuoteRate,
} from '../../swap/quote-estimate';
import { buildFinalQuoteRequest, buildPreviewRequest } from '../../swap/quote-mapping';
import { quoteSideFromEditedSide, type EditedSide } from '../../swap/quote-mode';
import { resolveStoredTokenSelection, storeTokenSelection } from '../../swap/token-selection';
import { finishQuoteTiming, startQuoteTiming } from '../../swap/quote-timing';
import { resolveSeedAmount } from '../../swap/seed-amount';
import { clampSlippageBps, getStoredSlippageBps, storeSlippageBps } from '../../swap/slippage';
import type { SwapStatus } from '../../swap/swap-machine';
import type { ThemeMode } from '../../theme/theme';
import {
  clearCustomTokens,
  getCustomTokens,
  removeCustomToken,
  saveCustomToken,
} from '../../tokens/custom-tokens';
import { getCommonTokens, isCommonToken, resolveDefaultTokenPair } from '../../tokens/common-tokens';
import { buildTokenRegistry } from '../../tokens/token-registry';
import { switchWalletChain } from '../../wallet/eip1193';
import { supportsAtomicBatch } from '../../wallet/eip5792';
import type { WalletState } from '../../wallet/wallet-types';
import { QuoteDetails } from '../../components/QuoteDetails';
import { SwapPanel } from '../../components/SwapPanel';
import { useLazyComponent } from '../../hooks/useLazyComponent';
import { useQuotePolling } from '../../hooks/useQuotePolling';
import { PRICE_ACTIVE_POLL_INTERVAL_MS, PRICE_IDLE_POLL_INTERVAL_MS, useTokenPricePolling } from '../../hooks/useTokenPricePolling';

const env = getEnv();
const routeFi = new RouteFiClient(env.routeFiBaseUrl);
const quoteRegistry = createDefaultQuoteSourceRegistry(routeFi);
const gecko = new GeckoTerminalClient(env.geckoTerminalBaseUrl);
const goPlus = new GoPlusClient(env.riskApiBaseUrl);
const QUOTE_DEBOUNCE_MS = 200;
const SEED_QUOTE_DELAY_MS = 300;

const loadTokenSelector = () => import('../../components/TokenSelector').then((module) => module.TokenSelector);
const loadManageTokensDialog = () => import('../../components/ManageTokensDialog').then((module) => module.ManageTokensDialog);
const loadSwapSettingsDialog = () => import('../../components/SwapSettingsDialog').then((module) => module.SwapSettingsDialog);
const loadSwapChartDialog = () => import('../../components/SwapChartDialog').then((module) => module.SwapChartDialog);
const loadTokenRiskDialog = () => import('../../components/TokenRiskDialog').then((module) => module.TokenRiskDialog);

function nativeTokenRisk(): TokenRiskSummary {
  return {
    severity: 'low',
    flags: [t('risk.nativeToken')],
    trusted: true,
    raw: null,
    items: [],
  };
}

function fallbackTokens(chainId: number): Token[] {
  const commonTokens = getCommonTokens(chainId);
  if (commonTokens.length >= 2) {
    const { tokenIn, tokenOut } = resolveDefaultTokenPair(chainId, commonTokens);
    return [
      ...(tokenIn ? [tokenIn] : []),
      ...(tokenOut ? [tokenOut] : []),
      ...commonTokens.filter((token) => token.address !== tokenIn?.address && token.address !== tokenOut?.address),
    ];
  }
  const chain = getChain(chainId);
  const native: Token = {
    chainId,
    address: ZERO_ADDRESS,
    symbol: chain.nativeCurrency.symbol,
    name: chain.nativeCurrency.name,
    decimals: chain.nativeCurrency.decimals,
  };
  const stable: Token = {
    chainId,
    address:
      chainId === 56
        ? '0x55d398326f99059ff775485246999027b3197955'
        : '0xdac17f958d2ee523a2206206994597c13d831ec7',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: chainId === 1 ? 6 : 18,
  };
  return [native, stable];
}

function previewOutput(preview: PreviewQuote | undefined, tokenOut: Token | undefined): string {
  const value = preview?.expectedAmountOut ?? preview?.requestedAmountOut;
  return value && tokenOut ? limitDecimalPlaces(unitsToDecimal(value, tokenOut.decimals), tokenOut.decimals) : '';
}

function previewInput(preview: PreviewQuote | undefined, tokenIn: Token | undefined): string {
  const value = preview?.requiredAmountIn ?? preview?.maxAmountIn;
  return value && tokenIn ? limitDecimalPlaces(unitsToDecimal(value, tokenIn.decimals), tokenIn.decimals) : '';
}

function safeDecimalToUnits(value: string, decimals: number): string | undefined {
  if (!value || Number(value) <= 0) return undefined;
  try {
    return decimalToUnits(value, decimals);
  } catch {
    return undefined;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function toSourceQuoteSide(side: 'EXACT_INPUT' | 'EXACT_OUTPUT'): SourceQuoteSide {
  return side === 'EXACT_INPUT' ? 'exactIn' : 'exactOut';
}

interface SwapPageProps {
  chainId: number;
  wallet?: WalletState;
  onWalletChange: (wallet: WalletState) => void;
  connectWallet: () => Promise<WalletState>;
  themeMode?: ThemeMode;
  onThemeChange?: (mode: ThemeMode) => void;
  onTradeRecorded?: (record: TradeRecord) => void;
  onOpenHistory?: () => void;
}

export function SwapPage(props: SwapPageProps) {
  const { chainId, wallet } = props;
  const [tokens, setTokens] = useState<Token[]>(() => fallbackTokens(chainId));
  const [tokenIn, setTokenIn] = useState<Token | undefined>(tokens[0]);
  const [tokenOut, setTokenOut] = useState<Token | undefined>(tokens[1]);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [editedSide, setEditedSide] = useState<EditedSide>('pay');
  const [slippageBps, setSlippageBps] = useState(() => getStoredSlippageBps());
  const [status, setStatus] = useState<SwapStatus>('idle');
  const [preview, setPreview] = useState<PreviewQuote>();
  const [previewKey, setPreviewKey] = useState('');
  const [executablePreviewKey, setExecutablePreviewKey] = useState('');
  const [currentQuoteKey, setCurrentQuoteKey] = useState('');
  const [quoteRate, setQuoteRate] = useState<QuoteRate>();
  const [estimatedQuoteActive, setEstimatedQuoteActive] = useState(false);
  const [quotePollingActive, setQuotePollingActive] = useState(false);
  const [finalQuote, setFinalQuote] = useState<FinalQuote>();
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [priceRefreshKey, setPriceRefreshKey] = useState(0);
  const [tokenInRisk, setTokenInRisk] = useState<TokenRiskSummary>();
  const [tokenOutRisk, setTokenOutRisk] = useState<TokenRiskSummary>();
  const [tokenInRiskLoading, setTokenInRiskLoading] = useState(false);
  const [tokenOutRiskLoading, setTokenOutRiskLoading] = useState(false);
  const [error, setError] = useState('');
  const [txStatus, setTxStatus] = useState('');
  const [txHash, setTxHash] = useState('');
  const [payBalance, setPayBalance] = useState<string>();
  const [receiveBalance, setReceiveBalance] = useState<string>();
  const [selectorSide, setSelectorSide] = useState<EditedSide | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [manageReturnSide, setManageReturnSide] = useState<EditedSide | null>(null);
  const [tokenSelectionReady, setTokenSelectionReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [riskDialogSide, setRiskDialogSide] = useState<'in' | 'out'>();
  const TokenSelector = useLazyComponent(selectorSide !== null, loadTokenSelector);
  const ManageTokensDialog = useLazyComponent(manageOpen, loadManageTokensDialog);
  const SwapSettingsDialog = useLazyComponent(settingsOpen, loadSwapSettingsDialog);
  const SwapChartDialog = useLazyComponent(chartOpen, loadSwapChartDialog);
  const TokenRiskDialog = useLazyComponent(Boolean(riskDialogSide), loadTokenRiskDialog);

  const customTokens = useMemo(() => getCustomTokens(chainId), [chainId, tokens.length]);
  const activeAmount = editedSide === 'pay' ? payAmount : receiveAmount;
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
    hasError: Boolean(error),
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
    status === 'approving' ||
    status === 'readyToSwap' ||
    status === 'batchSubmitting' ||
    status === 'swapSubmitting';
  const geckoNetwork = getChain(chainId).geckoNetwork;
  const pricePollIntervalMs = hasActiveAmount ? PRICE_ACTIVE_POLL_INTERVAL_MS : PRICE_IDLE_POLL_INTERVAL_MS;

  useQuotePolling({
    enabled: isPreviewFresh,
    hasActiveAmount,
    inputIdle: isPreviewFresh,
    submitting: quotePollingSubmitting,
    estimatedQuoteActive,
    requestKey: currentQuoteKey,
    context: pollingQuoteContext,
    registry: quoteRegistry,
    onPollingChange: setQuotePollingActive,
    onSuccess: (result) => {
      if (result.requestKey !== currentQuoteKey || !result.preview || !result.previewRequest) return;
      setCachedPreview(currentQuoteKey, result.preview);
      setPreview(result.preview);
      setPreviewKey(currentQuoteKey);
      setExecutablePreviewKey(result.sourceId === 'routefi' ? currentQuoteKey : '');
      if (result.sourceId !== 'routefi') setStatus('quoteUnavailable');
      setEstimatedQuoteActive(false);
      const nextRate = buildQuoteRate(result.previewRequest, result.preview, 'confirmed');
      if (nextRate) setQuoteRate(nextRate);
      if (result.previewRequest.quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(result.preview, tokenOut));
      else setPayAmount(previewInput(result.preview, tokenIn));
    },
  });
  useTokenPricePolling({
    enabled: Boolean(tokenIn || tokenOut),
    client: gecko,
    network: geckoNetwork,
    tokens: [tokenIn, tokenOut],
    intervalMs: pricePollIntervalMs,
    onRefreshStart: () => setPriceRefreshKey((key) => key + 1),
    onPrices: setPrices,
  });

  function updateSlippageBps(bps: number): void {
    const nextBps = clampSlippageBps(bps);
    setSlippageBps(nextBps);
    storeSlippageBps(nextBps);
  }

  useEffect(() => {
    // session 只保存在内存中，符合后端文档建议，避免长期暴露给插件或 XSS。
    routeFi
      .createClientSession({ chainId, wallet: wallet?.account })
      .catch(() => routeFi.setSessionToken(null));
  }, [chainId, wallet?.account]);

  useEffect(() => {
    let ignore = false;
    setTokenSelectionReady(false);
    routeFi
      .getTokens(chainId)
      .catch(() => fallbackTokens(chainId))
      .then((backendTokens) => {
        if (ignore) return;
        const merged = buildTokenRegistry(chainId, backendTokens, getCustomTokens(chainId)).tokens;
        const selected = resolveStoredTokenSelection(chainId, merged);
        setTokens(merged);
        setTokenIn(selected.tokenIn);
        setTokenOut(selected.tokenOut);
        setTokenSelectionReady(true);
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
    let ignore = false;
    setPayBalance(undefined);
    setReceiveBalance(undefined);
    if (!wallet) return;

    const loadBalances = async () => {
      try {
        const { readTokenBalance } = await import('../../wallet/balances');
        const [nextPayBalance, nextReceiveBalance] = await Promise.all([
          tokenIn ? readTokenBalance(wallet.account, tokenIn) : Promise.resolve(undefined),
          tokenOut ? readTokenBalance(wallet.account, tokenOut) : Promise.resolve(undefined),
        ]);
        if (!ignore) {
          setPayBalance(nextPayBalance);
          setReceiveBalance(nextReceiveBalance);
        }
      } catch {
        if (!ignore) {
          setPayBalance(undefined);
          setReceiveBalance(undefined);
        }
      }
    };

    void loadBalances();
    return () => {
      ignore = true;
    };
  }, [wallet, tokenIn, tokenOut]);

  useEffect(() => {
    if (!tokenIn || !tokenOut || activeAmount) return;
    const quoteSide = 'EXACT_INPUT' as const;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      try {
        const request = buildPreviewRequest({
          chainId,
          tokenIn,
          tokenOut,
          payAmount: resolveSeedAmount(tokenIn),
          receiveAmount: '',
          quoteSide,
          slippageBps,
          feeMode: 'FROM_INPUT',
          feeConfigVersion: getChain(chainId).feeConfigVersion,
        });
        const quoteKey = buildQuoteCacheKey(request);
        const cachedSeed = getCachedPreview(quoteKey);
        if (cachedSeed) {
          const cachedRate = buildQuoteRate(request, cachedSeed, 'seed');
          if (cachedRate) setQuoteRate(cachedRate);
          return;
        }
        const seedResult = await requestQuoteFromRegistry(
          quoteRegistry,
          {
            chainId,
            inputToken: tokenIn,
            outputToken: tokenOut,
            payAmount: resolveSeedAmount(tokenIn),
            receiveAmount: '',
            quoteSide: 'exactIn',
            slippageBps,
            feeMode: 'FROM_INPUT',
            feeConfigVersion: getChain(chainId).feeConfigVersion,
          },
          { requestKey: quoteKey, signal: controller.signal },
        );
        const seedPreview = seedResult.preview;
        if (!seedPreview) return;
        const nextRate = buildQuoteRate(request, seedPreview, 'seed');
        if (!nextRate) return;
        setCachedPreview(quoteKey, seedPreview);
        setQuoteRate(nextRate);
      } catch (seedError) {
        // seed 预询价只用于体感优化，失败不能打断用户正常手动询价。
        if (!isAbortError(seedError)) return;
      }
    }, SEED_QUOTE_DELAY_MS);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [chainId, tokenIn, tokenOut, activeAmount, slippageBps]);

  useEffect(() => {
    setFinalQuote(undefined);
    setExecutablePreviewKey('');
    setError('');

    if (!tokenIn || !tokenOut) {
      return;
    }
    if (!activeAmount || Number(activeAmount) <= 0) {
      setStatus('idle');
      setPreview(undefined);
      setPreviewKey('');
      setCurrentQuoteKey('');
      setExecutablePreviewKey('');
      setEstimatedQuoteActive(false);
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
      return;
    }
    const quoteKey = buildQuoteCacheKey(request);
    setCurrentQuoteKey(quoteKey);

    // 只接受当前输入对应的 preview，旧请求晚返回时不允许覆盖 UI 状态。
    let cancelled = false;
    const controller = new AbortController();
    setStatus('previewLoading');
    const cachedPreview = getCachedPreview(quoteKey);
    if (cachedPreview) {
      setPreview(cachedPreview);
      setPreviewKey(quoteKey);
      if (quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(cachedPreview, tokenOut));
      else setPayAmount(previewInput(cachedPreview, tokenIn));
    }
    const timeout = window.setTimeout(async () => {
      const timing = startQuoteTiming('swap-preview');
      try {
        const quoteResult = await requestQuoteFromRegistry(
          quoteRegistry,
          {
            chainId,
            inputToken: tokenIn,
            outputToken: tokenOut,
            payAmount,
            receiveAmount,
            quoteSide: toSourceQuoteSide(quoteSide),
            slippageBps,
            feeMode: 'FROM_INPUT',
            feeConfigVersion: getChain(chainId).feeConfigVersion,
          },
          { requestKey: quoteKey, signal: controller.signal },
        );
        const nextPreview = quoteResult.preview;
        if (!nextPreview) throw new Error(t('swap.noPreviewQuote'));
        finishQuoteTiming(timing, {
          status: 'success',
          debounceMs: QUOTE_DEBOUNCE_MS,
          chainId,
          quoteSide,
          tokenIn: tokenIn.symbol,
          tokenOut: tokenOut.symbol,
          cacheStatus: cachedPreview ? 'hit' : 'miss',
        });
        if (cancelled) return;
        setCachedPreview(quoteKey, nextPreview);
        setPreview(nextPreview);
        setPreviewKey(quoteKey);
        setExecutablePreviewKey(quoteResult.sourceId === 'routefi' ? quoteKey : '');
        setEstimatedQuoteActive(false);
        const nextRate = buildQuoteRate(request, nextPreview, 'confirmed');
        if (nextRate) setQuoteRate(nextRate);
        if (quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(nextPreview, tokenOut));
        else setPayAmount(previewInput(nextPreview, tokenIn));
        setStatus(quoteResult.sourceId === 'routefi' ? 'previewReady' : 'quoteUnavailable');
      } catch (quoteError) {
        if (isAbortError(quoteError)) {
          finishQuoteTiming(timing, {
            status: 'aborted',
            debounceMs: QUOTE_DEBOUNCE_MS,
            chainId,
            tokenIn: tokenIn.symbol,
            tokenOut: tokenOut.symbol,
            cacheStatus: cachedPreview ? 'hit' : 'miss',
          });
          return;
        }
        finishQuoteTiming(timing, {
          status: 'error',
          debounceMs: QUOTE_DEBOUNCE_MS,
          chainId,
          tokenIn: tokenIn.symbol,
          tokenOut: tokenOut.symbol,
          cacheStatus: cachedPreview ? 'hit' : 'miss',
        });
        if (cancelled) return;
        setStatus('error');
        setError(friendlyError(quoteError));
      }
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [chainId, tokenIn, tokenOut, activeAmount, editedSide, slippageBps]);

  useEffect(() => {
    let ignore = false;
    setTokenInRisk(undefined);
    setTokenInRiskLoading(false);
    if (!tokenIn) return;
    if (isCommonToken(tokenIn)) return;
    if (tokenIn.address.toLowerCase() === ZERO_ADDRESS) {
      setTokenInRisk(nativeTokenRisk());
      return;
    }
    const riskKey = buildRiskCacheKey(chainId, tokenIn.address);
    const cachedRisk = getCachedRisk(riskKey);
    if (cachedRisk !== undefined) {
      setTokenInRisk(summarizeTokenRisk(cachedRisk));
      return;
    }
    setTokenInRiskLoading(true);
    goPlus
      .getTokenSecurity(chainId, tokenIn.address)
      .then((payload) => {
        setCachedRisk(riskKey, payload);
        if (!ignore) setTokenInRisk(summarizeTokenRisk(payload));
      })
      .catch(() => {
        if (!ignore) setTokenInRisk(summarizeTokenRisk(null));
      })
      .finally(() => {
        if (!ignore) setTokenInRiskLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [chainId, tokenIn]);

  useEffect(() => {
    let ignore = false;
    setTokenOutRisk(undefined);
    setTokenOutRiskLoading(false);
    if (!tokenOut) return;
    if (isCommonToken(tokenOut)) return;
    if (tokenOut.address.toLowerCase() === ZERO_ADDRESS) {
      setTokenOutRisk(nativeTokenRisk());
      return;
    }
    const riskKey = buildRiskCacheKey(chainId, tokenOut.address);
    const cachedRisk = getCachedRisk(riskKey);
    if (cachedRisk !== undefined) {
      setTokenOutRisk(summarizeTokenRisk(cachedRisk));
      return;
    }
    setTokenOutRiskLoading(true);
    goPlus
      .getTokenSecurity(chainId, tokenOut.address)
      .then((payload) => {
        setCachedRisk(riskKey, payload);
        if (!ignore) setTokenOutRisk(summarizeTokenRisk(payload));
      })
      .catch(() => {
        if (!ignore) setTokenOutRisk(summarizeTokenRisk(null));
      })
      .finally(() => {
        if (!ignore) setTokenOutRiskLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [chainId, tokenOut]);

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
    if (quoteResult.sourceId !== 'routefi') throw new Error(t('swap.internalSubmitPending'));
    const nextPreview = quoteResult.preview;
    if (!nextPreview) throw new Error(t('swap.noPreviewQuote'));
    setCachedPreview(quoteKey, nextPreview);
    setPreview(nextPreview);
    setPreviewKey(quoteKey);
    setExecutablePreviewKey(quoteKey);
    setCurrentQuoteKey(quoteKey);
    setEstimatedQuoteActive(false);
    const nextRate = buildQuoteRate(request, nextPreview, 'confirmed');
    if (nextRate) setQuoteRate(nextRate);
    if (request.quoteSide === 'EXACT_INPUT') setReceiveAmount(previewOutput(nextPreview, tokenOut));
    else setPayAmount(previewInput(nextPreview, tokenIn));
    return { request, preview: nextPreview };
  };

  const submit = async () => {
    setError('');
    setTxStatus('');
    setTxHash('');
    if (!wallet) {
      try {
        await props.connectWallet();
      } catch (connectError) {
        setError(connectError instanceof Error ? connectError.message : t('swap.connectWalletFailed'));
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

      const recordSubmittedTrade = (swapHash: `0x${string}`) => {
        setTxHash(swapHash);
        setTxStatus(t('swap.txSubmitted'));
        setStatus('previewReady');
        props.onTradeRecorded?.({
          id: `${Date.now()}-${swapHash}`,
          chainId,
          wallet: activeWallet.account,
          status: 'submitted',
          tokenInSymbol: tokenIn?.symbol ?? '',
          tokenOutSymbol: tokenOut?.symbol ?? '',
          amountIn: payAmount,
          amountOut: receiveAmount,
          routeLabel: preview?.route?.label ?? preview?.route?.protocols?.join(', '),
          txHash: swapHash,
          riskSeverity: tokenOutRisk?.severity,
          createdAt: Date.now(),
        });
      };

      if (status === 'approveReady' && finalQuote) {
        setStatus('approving');
        const { submitApproveTx } = await import('../../wallet/transactions');
        await submitApproveTx(activeWallet, finalQuote);
        setTxStatus(t('swap.approveConfirmed'));
        setStatus('readyToSwap');
        return;
      }

      if (status === 'readyToSwap' && finalQuote) {
        setStatus('swapSubmitting');
        const { submitSwapTx } = await import('../../wallet/transactions');
        const swapHash = await submitSwapTx(activeWallet, finalQuote);
        recordSubmittedTrade(swapHash);
        return;
      }

      setStatus('finalLoading');
      const refreshed = isPreviewFresh
        ? { request: buildCurrentPreviewRequest(activeWallet.account), preview: preview as PreviewQuote }
        : await refreshExecutablePreview(activeWallet.account);
      const nextFinal =
        finalQuote ??
        (await routeFi.getSignedMultihopQuote(
          buildFinalQuoteRequest(refreshed.request, refreshed.preview, activeWallet.account),
        ));
      setFinalQuote(nextFinal);

      if (nextFinal.needApprove) {
        const batchSupported = await supportsAtomicBatch(activeWallet);
        if (batchSupported) {
          setStatus('batchSubmitting');
          const { submitBatchedFinalQuote } = await import('../../wallet/transactions');
          const result = await submitBatchedFinalQuote(activeWallet, nextFinal);
          if (result.swapHash) recordSubmittedTrade(result.swapHash);
          else {
            setTxStatus(t('swap.batchSubmitted'));
            setStatus('previewReady');
          }
          return;
        }
        setStatus('approveReady');
        return;
      }

      setStatus('swapSubmitting');
      const { submitSwapTx } = await import('../../wallet/transactions');
      const swapHash = await submitSwapTx(activeWallet, nextFinal);
      recordSubmittedTrade(swapHash);
    } catch (submitError) {
      setStatus('error');
      setError(friendlyError(submitError));
    }
  };

  const resetQuoteAfterTokenChange = () => {
    setPreview(undefined);
    setPreviewKey('');
    setExecutablePreviewKey('');
    setCurrentQuoteKey('');
    setQuoteRate(undefined);
    setEstimatedQuoteActive(false);
    setFinalQuote(undefined);
    setError('');
    setTxStatus('');
    setTxHash('');
    if (editedSide === 'pay') setReceiveAmount('');
    else setPayAmount('');
  };

  const selectToken = (token: Token) => {
    resetQuoteAfterTokenChange();
    if (selectorSide === 'pay') setTokenIn(token);
    if (selectorSide === 'receive') setTokenOut(token);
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
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setPayAmount(tokenOut ? limitDecimalPlaces(receiveAmount, tokenOut.decimals) : receiveAmount);
    setReceiveAmount(tokenIn ? limitDecimalPlaces(payAmount, tokenIn.decimals) : payAmount);
  };

  const quickAmount = (percent: number) => {
    if (!payBalance || Number(payBalance) <= 0) return;
    const next = tokenIn
      ? limitDecimalPlaces((Number(payBalance) * (percent / 100)).toString(), tokenIn.decimals)
      : (Number(payBalance) * (percent / 100)).toString();
    setEditedSide('pay');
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
        setReceiveAmount(
          estimatedOut ? limitDecimalPlaces(unitsToDecimal(estimatedOut, tokenOut.decimals), tokenOut.decimals) : '',
        );
      } else {
        const amountOutUnits = decimalToUnits(value, tokenOut.decimals);
        const estimatedIn = estimateAmountIn(amountOutUnits, quoteRate);
        setPayAmount(
          estimatedIn ? limitDecimalPlaces(unitsToDecimal(estimatedIn, tokenIn.decimals), tokenIn.decimals) : '',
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
          status={status}
          error={error}
          valuation={valuation}
          tokenInRisk={tokenInRisk}
          tokenOutRisk={tokenOutRisk}
          tokenInRiskLoading={tokenInRiskLoading}
          tokenOutRiskLoading={tokenOutRiskLoading}
          txStatus={txStatus}
          txHash={txHash}
          onOpenChart={() => setChartOpen(true)}
          onOpenHistory={props.onOpenHistory}
          onOpenRisk={(side) => setRiskDialogSide(side)}
          onPayAmount={(value) => {
            setEditedSide('pay');
            const next = tokenIn ? limitDecimalPlaces(value, tokenIn.decimals) : value;
            setPayAmount(next);
            applyLocalEstimate('pay', next);
          }}
          onReceiveAmount={(value) => {
            setEditedSide('receive');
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
          showDetails={hasActiveAmount}
          details={
            <QuoteDetails
              preview={preview}
              tokenIn={tokenIn}
              tokenOut={tokenOut}
              tokens={tokens}
              chainId={chainId}
              prices={prices}
              priceRefreshIntervalMs={pricePollIntervalMs}
              priceRefreshKey={priceRefreshKey}
              slippageBps={slippageBps}
              onEditSlippage={() => setSettingsOpen(true)}
            />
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
          onClose={() => setSettingsOpen(false)}
          onThemeChange={props.onThemeChange ?? (() => undefined)}
          onSlippage={updateSlippageBps}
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
    </>
  );
}
