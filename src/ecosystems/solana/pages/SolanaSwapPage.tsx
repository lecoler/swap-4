import { useSolanaTokens, loadSolanaStaticDataRuntime } from './use-solana-tokens';
import { useSolanaBalances } from './use-solana-balances';
import { TokenRankingLoading } from '../../../shared/token-ranking/TokenRankingLoading';
import { loadTokenRankingPanel, useTokenRankingContent } from '../../../shared/token-ranking/use-token-ranking-content';
import { useBannerContent, loadSwapBanner } from '../../../shared/components/swap/use-banner-content';
import { useSolanaQuote } from './use-solana-quote';
import { registerSolanaRefreshTask } from './solana-refresh-task';
import { useSwapDialog } from '../../../shared/hooks/use-swap-dialog';
import { createLazyModuleLoader } from '../../../shared/async/lazy-module';
import type { Connection } from '@solana/web3.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SwapPanelView } from '../../../shared/components/swap/SwapPanelView';
import { SwapBannerPlaceholder } from '../../../shared/components/swap/SwapBannerPlaceholder';
import { TokenDialogShell } from '../../../shared/components/swap/TokenDialogShell';
import { ConnectWalletButton } from '../../../shared/components/wallet/WalletActionButton';
import { Button } from '../../../shared/components/Button';
import type { ActiveStaticTokenRankingItem } from '../../../shared/static-data';
import { readTokenRankingVisibility, writeTokenRankingVisibility } from '../../../shared/token-ranking/visibility';
import { formatBalanceAmount, formatUsdAmount } from '../../../shared/format/number';
import { useLazyComponent, useLazyComponentResource } from '../../../shared/hooks/useLazyComponent';
import {
  useFirstScreenIdleReady,
  useNearViewportReady,
} from '../../../shared/hooks/use-first-screen-idle-ready';
import { t, type Locale } from '../../../shared/i18n';
import { ANNOUNCEMENT_IDLE_MIN_DELAY_MS } from '../../../shared/scheduler/idle-timing';
import { parseSolanaUnits, formatSolanaUnits } from '../domains/amount';
import { getSolanaTokenIdentityKey } from '../domains/address';
import { SOLANA_CHAIN_ID, SOL_NATIVE_TOKEN_ID, WSOL_MINT } from '../domains/config';
import { isSolanaCommonToken } from '../domains/token-list';
import {
  applySolanaTokenPairSelection,
  type SolanaTokenBalanceInfo,
} from '../domains/token-selection';
import type { SwapRiskView } from '../../../shared/components/swap';
import type { SolanaPriorityLevel, SolanaToken, SolanaTrade } from '../domains/types';
import {
  type SolanaWalletProvider,
} from '../domains/wallet';
import { formatSolanaPriceImpactPercent } from '../components/solana-price-impact';
import { toSolanaSwapTokenView } from '../components/solana-token-view';

interface SolanaSwapPageProps {
  locale?: Locale;
  walletAddress?: string;
  provider?: SolanaWalletProvider;
  connection?: Connection;
  getConnection?: () => Promise<Connection>;
  themeMode: 'light' | 'dark';
  onThemeChange: (mode: 'light' | 'dark') => void;
  onConnectWallet: () => void;
  onOpenHistory?: () => void;
  onPrimaryStaticContentReady?: () => void;
  onBlockingModalChange?: (open: boolean) => void;
  onTransaction: (input: {
    status: 'submitting' | 'submitted' | 'success' | 'failed';
    title: string;
    description?: string;
    signature?: string;
    trade?: SolanaTrade;
    type: 'swap' | 'wrap' | 'unwrap';
  }) => void;
}

type TokenSide = 'pay' | 'receive';

const DEFAULT_SLIPPAGE_BPS = 500;
const SOLANA_PRICE_REFRESH_INTERVAL_MS = 15_000;
const loadSolanaTokenSelector = () => import('../components/SolanaTokenSelector').then((module) => module.SolanaTokenSelector);
const loadSolanaManageTokensDialog = () =>
  import('../components/SolanaManageTokensDialog').then((module) => module.SolanaManageTokensDialog);
const loadSolanaSettingsDialog = () => import('../components/SolanaSettingsDialog').then((module) => module.SolanaSettingsDialog);
const loadSolanaRiskDialog = () => import('../components/SolanaRiskDialog').then((module) => module.SolanaRiskDialog);
const loadSolanaSwapChartDialog = () =>
  import('../components/SolanaSwapChartDialog').then((module) => module.SolanaSwapChartDialog);
const loadSolanaRouteDetailsDialog = () =>
  import('../components/SolanaRouteDetailsDialog').then((module) => module.SolanaRouteDetailsDialog);
const loadSolanaTradeDetails = () => import('../components/SolanaTradeDetails').then((module) => module.SolanaTradeDetails);
type SolanaRankingPurchaseRuntime = typeof import('../domains/ranking-purchase');

const loadSolanaQuoteRuntime = () => import('../domains/quote');
const preloadSolanaQuoteRuntime = () => loadSolanaQuoteRuntime().catch(() => undefined);

const loadSolanaRankingPurchaseRuntime = /* @__PURE__ */ createLazyModuleLoader((): Promise<SolanaRankingPurchaseRuntime> => import('../domains/ranking-purchase'));

function resolveSolanaConnection(props: Pick<SolanaSwapPageProps, 'connection' | 'getConnection'>): Promise<Connection> {
  if (props.connection) return Promise.resolve(props.connection);
  if (props.getConnection) return props.getConnection();
  return Promise.reject(new Error('Solana connection is unavailable'));
}

type SolanaRiskAssessment = Awaited<ReturnType<typeof import('../domains/risk-cache').fetchSolanaRiskAssessment>>;

function riskView(assessment: SolanaRiskAssessment | undefined, loading?: boolean): SwapRiskView | undefined {
  if (!assessment && !loading) return undefined;
  return { label: t('Risk Check'), level: loading ? 'loading' : assessment?.summary.level ?? 'unknown', loading };
}

function fetchSolanaRiskAssessment(
  mint: string,
  fetcher?: typeof fetch,
  now?: number): Promise<SolanaRiskAssessment> {
  return import('../domains/risk-cache').then((module) => module.fetchSolanaRiskAssessment(mint, fetcher, now));
}

function tokenKey(token: SolanaToken): string {
  return getSolanaTokenIdentityKey(token.mint);
}

function parseAmount(value: string, token: SolanaToken | undefined): bigint | undefined {
  if (!token || !value.trim()) return undefined;
  try {
    return parseSolanaUnits(value, token.decimals);
  } catch {
    return undefined;
  }
}

function formatTokenBalance(balance: SolanaTokenBalanceInfo | undefined): string | undefined {
  if (!balance) return undefined;
  return formatBalanceAmount(balance.formatted) ?? balance.formatted;
}

function parsePositiveDisplayAmount(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function normalizePagePriceMint(mint: string): string {
  return mint === SOL_NATIVE_TOKEN_ID ? WSOL_MINT : mint;
}

function formatSolanaUsdValue(
  amount: string,
  token: SolanaToken | undefined,
  pricesByMint: Record<string, number>,
): string | undefined {
  const numericAmount = parsePositiveDisplayAmount(amount);
  if (numericAmount === undefined || !token) return undefined;
  const price = pricesByMint[normalizePagePriceMint(token.mint)];
  if (!Number.isFinite(price) || price <= 0) return undefined;
  return formatUsdAmount(numericAmount * price);
}

function isSolanaFullBalanceUnwrap(payToken: SolanaToken | undefined, receiveToken: SolanaToken | undefined): boolean {
  return payToken?.mint === WSOL_MINT && receiveToken?.mint === SOL_NATIVE_TOKEN_ID;
}

function toSolanaUsdPriceMap(prices: Record<string, { usdPrice: number; }>): Record<string, number> {
  return Object.fromEntries(Object.entries(prices).map(([mint, price]) => [mint, price.usdPrice]));
}

function priceImpactLevel(priceImpactPct: string | undefined): 'low' | 'medium' | 'high' | undefined {
  const numeric = Math.abs(Number(priceImpactPct));
  if (!Number.isFinite(numeric)) return undefined;
  if (numeric >= 5) return 'high';
  if (numeric >= 1) return 'medium';
  return 'low';
}

export function SolanaSwapPage(props: SolanaSwapPageProps) {
  const [primaryStaticContentReady, setPrimaryStaticContentReady] = useState(false);
  const [rankingVisible, setRankingVisible] = useState(readTokenRankingVisibility);
  const swapAnchorRef = useRef<HTMLDivElement>(null);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [pricesByMint, setPricesByMint] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [slippageBps, setSlippageBps] = useState(DEFAULT_SLIPPAGE_BPS);
  const [autoSlippage, setAutoSlippage] = useState(false);
  const [priorityLevel, setPriorityLevel] = useState<SolanaPriorityLevel>('medium');
  const dialogs = useSwapDialog(props.onBlockingModalChange);
  const activeDialog = dialogs.active;
  const selectorSide = activeDialog?.kind === 'select' ? activeDialog.side : undefined;
  const manageOpen = activeDialog?.kind === 'manage';
  const tokenDialogOpen = Boolean(selectorSide) || manageOpen;
  const settingsOpen = activeDialog?.kind === 'settings';
  const riskSide = activeDialog?.kind === 'risk' ? activeDialog.side : undefined;
  const chartOpen = activeDialog?.kind === 'chart';
  const routeDetailsOpen = activeDialog?.kind === 'route';
  const secondaryRuntimeReady = useFirstScreenIdleReady();
  const catalog = useSolanaTokens({ walletAddress: props.walletAddress, secondaryRuntimeReady, selectorOpen: Boolean(selectorSide) });
  const { tokens, importedTokens, payToken, receiveToken, ready: tokenSelectionReady,
    shareLinkError, importToken, removeImportedToken, clearImportedTokens } = catalog;
  const bannerAutoLoadReady = useFirstScreenIdleReady(
    primaryStaticContentReady,
    ANNOUNCEMENT_IDLE_MIN_DELAY_MS,
  );
  const bannerViewport = useNearViewportReady<HTMLDivElement>(true, '300px 0px');
  const [activeBanners, bannerLoading, bannerError, retryBanner] = useBannerContent('solana', bannerViewport.ready, bannerAutoLoadReady);
  const rankingViewport = useNearViewportReady(rankingVisible);
  const SwapBanner = useLazyComponent(bannerViewport.ready, loadSwapBanner);
  const [riskByMint, setRiskByMint] = useState<Record<string, SolanaRiskAssessment>>({});
  const [riskLoadingByMint, setRiskLoadingByMint] = useState<Record<string, boolean>>({});
  const SolanaTokenSelectorResource = useLazyComponentResource(Boolean(selectorSide), loadSolanaTokenSelector);
  const SolanaTokenSelector = SolanaTokenSelectorResource.Component;
  const SolanaManageTokensDialogResource = useLazyComponentResource(
    manageOpen || (Boolean(selectorSide) && Boolean(SolanaTokenSelector)),
    loadSolanaManageTokensDialog,
  );
  const SolanaManageTokensDialog = SolanaManageTokensDialogResource.Component;
  const SolanaSettingsDialog = useLazyComponent(settingsOpen, loadSolanaSettingsDialog);
  const SolanaRiskDialog = useLazyComponent(Boolean(riskSide), loadSolanaRiskDialog);
  const SolanaSwapChartDialog = useLazyComponent(chartOpen, loadSolanaSwapChartDialog);
  const SolanaRouteDetailsDialog = useLazyComponent(routeDetailsOpen, loadSolanaRouteDetailsDialog);
  const submittingRef = useRef(false);
  const getBalanceConnection = useCallback(() => resolveSolanaConnection(props), [props.connection, props.getConnection]);
  const { balances, refreshBalances } = useSolanaBalances({
    walletAddress: props.walletAddress, tokens, getConnection: getBalanceConnection,
    enabled: tokenSelectionReady,
  });

  const handlePrimaryStaticContentReady = useCallback(() => {
    setPrimaryStaticContentReady(true);
    props.onPrimaryStaticContentReady?.();
  }, [props.onPrimaryStaticContentReady]);
  const rawPayAmount = parseAmount(payAmount, payToken);
  const { quote, quoteLoading, quoteRefreshing, quoteCriticalWindowActive, quoteError, clearQuote, reportQuoteError } = useSolanaQuote({
    payToken, receiveToken, rawPayAmount, slippageBps, autoSlippage, setReceiveAmount,
  });
  useEffect(() => {
    const onPopState = () => {
      setPayAmount('');
      setReceiveAmount('');
      clearQuote();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [clearQuote]);
  const hasSolanaPriceAmount = Boolean(parsePositiveDisplayAmount(payAmount) ?? parsePositiveDisplayAmount(receiveAmount));
  const solanaPriceMints = useMemo(
    () => (hasSolanaPriceAmount && payToken && receiveToken
      ? [...new Set([
        normalizePagePriceMint(payToken.mint),
        normalizePagePriceMint(receiveToken.mint),
      ])]
      : []),
    [hasSolanaPriceAmount, payToken, receiveToken],
  );
  const solanaPriceKey = useMemo(() => solanaPriceMints.join('|'), [solanaPriceMints]);

  const rankingTokenKey = useMemo(
    () => tokens.map((token) => token.mint).sort().join('|'),
    [tokens],
  );

  const [rankingItems, rankingLoading, rankingError, retryRanking, rankingRuntimeReady] = useTokenRankingContent(
    SOLANA_CHAIN_ID,
    rankingTokenKey,
    rankingVisible && rankingViewport.ready,
    tokenSelectionReady,
    quoteCriticalWindowActive || submitting,
    1_200,
  );
  const TokenRankingPanel = useLazyComponent(rankingRuntimeReady, loadTokenRankingPanel);

  useEffect(() => {
    const watched = [payToken, receiveToken].filter(Boolean) as SolanaToken[];
    for (const token of watched) {
      if (token.isNative || token.mint === SOL_NATIVE_TOKEN_ID || isSolanaCommonToken(token.mint)) continue;
      const mint = token.mint;
      if (riskByMint[mint] || riskLoadingByMint[mint]) continue;
      setRiskLoadingByMint((state) => ({ ...state, [mint]: true }));
      void fetchSolanaRiskAssessment(mint)
        .then((risk) => setRiskByMint((state) => ({ ...state, [mint]: risk })))
        .finally(() => setRiskLoadingByMint((state) => ({ ...state, [mint]: false })));
    }
  }, [payToken, receiveToken, riskByMint, riskLoadingByMint]);

  useEffect(() => {
    if (!solanaPriceKey) {
      setPricesByMint({});
      return;
    }

    let ignore = false;
    const priceMints = solanaPriceKey.split('|').filter(Boolean);
    const loadPrices = async () => {
      try {
        const priceRuntime = await import('../domains/price');
        const prices = await priceRuntime.fetchSolanaPricesCached(priceMints);
        if (!ignore) setPricesByMint(toSolanaUsdPriceMap(prices));
      } catch {
        if (!ignore) setPricesByMint({});
      }
    };

    void loadPrices();
    const unregisterRefresh = registerSolanaRefreshTask({
      id: 'solana-swap-price-refresh',
      intervalMs: SOLANA_PRICE_REFRESH_INTERVAL_MS,
      run: loadPrices,
      dependencyKey: () => solanaPriceKey,
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
    });

    return () => {
      ignore = true;
      unregisterRefresh();
    };
  }, [solanaPriceKey]);

  const payBalance = payToken ? balances[tokenKey(payToken)] : undefined;
  const receiveBalance = receiveToken ? balances[tokenKey(receiveToken)] : undefined;
  const unwrapsFullWsolBalance = isSolanaFullBalanceUnwrap(payToken, receiveToken);
  const fullUnwrapAmount = unwrapsFullWsolBalance && payToken && payBalance && payBalance.raw > 0n
    ? formatSolanaUnits(payBalance.raw, payToken.decimals)
    : '';

  useEffect(() => {
    if (!unwrapsFullWsolBalance) return;
    setPayAmount((current) => current === fullUnwrapAmount ? current : fullUnwrapAmount);
    setReceiveAmount((current) => current === fullUnwrapAmount ? current : fullUnwrapAmount);
  }, [fullUnwrapAmount, unwrapsFullWsolBalance]);

  const insufficientBalance = Boolean(rawPayAmount && payBalance && rawPayAmount > payBalance.raw);
  const payRisk = payToken ? riskByMint[payToken.mint] : undefined;
  const receiveRisk = receiveToken ? riskByMint[receiveToken.mint] : undefined;
  const riskToken = riskSide === 'pay' ? payToken : riskSide === 'receive' ? receiveToken : undefined;
  const selectedRisk = riskSide === 'pay' ? payRisk : riskSide === 'receive' ? receiveRisk : undefined;
  const selectedRiskLoading = riskToken ? riskLoadingByMint[riskToken.mint] : false;
  const priceImpactText = formatSolanaPriceImpactPercent(quote?.priceImpactPct);
  const payUsdText = formatSolanaUsdValue(payAmount, payToken, pricesByMint);
  const receiveUsdText = formatSolanaUsdValue(receiveAmount, receiveToken, pricesByMint)
    ?? (quote?.swapUsdValue ? formatUsdAmount(Number(quote.swapUsdValue)) : undefined);
  const showSwapDetails = Boolean(payAmount.trim() || quote);
  const SolanaTradeDetails = useLazyComponent(showSwapDetails, loadSolanaTradeDetails);
  const submitDisabled = submitting
    || quoteLoading
    || !payToken
    || !receiveToken
    || !rawPayAmount
    || rawPayAmount <= 0n
    || insufficientBalance
    || Boolean(quoteError && !quote);
  const submitText = !props.walletAddress
    ? t('Connect wallet first')
    : !payToken || !receiveToken
      ? t('Select token')
      : !rawPayAmount || rawPayAmount <= 0n
        ? t('Enter amount')
        : insufficientBalance
          ? t('Insufficient balance')
          : quoteLoading
            ? t('Finding the best route')
            : quoteError && !quote
              ? t('No quote')
              : submitting
                ? t('Submitting swap')
                : t('Confirm Swap');

  const toggleRanking = () => {
    setRankingVisible((current) => {
      const next = !current;
      writeTokenRankingVisibility(next);
      return next;
    });
  };

  const preloadTokenSelector = () => {
    void Promise.all([loadSolanaTokenSelector(), loadSolanaStaticDataRuntime()]).catch(() => undefined);
  };

  const buyRankingToken = async (item: ActiveStaticTokenRankingItem) => {
    const { resolveSolanaRankingPurchasePair } = await loadSolanaRankingPurchaseRuntime();
    const pair = resolveSolanaRankingPurchasePair({ address: item.address, tokens });
    if (!pair) {
      reportQuoteError(t('This ranked token is unavailable on the current network.'));
      return;
    }
    catalog.choosePair(pair.payToken, pair.receiveToken);
    setPayAmount('');
    setReceiveAmount('');
    clearQuote();
    reportQuoteError('');
    const scrollToSwap = () => swapAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(scrollToSwap);
    else window.setTimeout(scrollToSwap, 0);
  };

  const selectToken = (side: TokenSide, token: SolanaToken) => {
    const next = applySolanaTokenPairSelection({ payToken, receiveToken }, side, token);
    catalog.choosePair(next.payToken, next.receiveToken);
    dialogs.close();
    clearQuote();
    setReceiveAmount('');
  };

  const tradeContextRef = useRef({ key: '', provider: props.provider });
  const tradeMountedRef = useRef(true);
  useEffect(() => () => { tradeMountedRef.current = false; }, []);
  tradeContextRef.current = {
    key: [props.walletAddress, payToken?.mint, receiveToken?.mint, payAmount, slippageBps, autoSlippage, priorityLevel].join(':'),
    provider: props.provider,
  };

  const submit = async () => {
    if (submittingRef.current) return;
    if (!props.walletAddress || !props.provider) {
      props.onConnectWallet();
      return;
    }
    if (!payToken || !receiveToken || !rawPayAmount || submitDisabled) return;

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const submittedTrade = quote ?? {
        inputToken: payToken,
        outputToken: receiveToken,
        inputAmount: rawPayAmount.toString(),
        outputAmount: parseSolanaUnits(receiveAmount || '0', receiveToken.decimals).toString(),
      };
      const capturedContext = tradeContextRef.current;
      const isCurrent = () => tradeMountedRef.current && capturedContext.key === tradeContextRef.current.key
        && capturedContext.provider === tradeContextRef.current.provider;
      const { executeSolanaTrade } = await import('./solana-trade-execution');
      const { signature, type } = await executeSolanaTrade({
        walletAddress: props.walletAddress,
        provider: props.provider,
        trade: submittedTrade,
        priorityLevel,
        dynamicSlippage: autoSlippage,
        getConnection: () => resolveSolanaConnection(props),
        isCurrent,
        onSubmitted: (submittedSignature, submittedType) => {
          props.onTransaction({ status: 'submitted', title: t('Submitted'), signature: submittedSignature, trade: submittedTrade, type: submittedType });
          if (isCurrent()) void refreshBalances({ force: true });
        },
      });
      props.onTransaction({ status: 'success', title: t('Success'), signature, trade: submittedTrade, type });
      if (isCurrent()) {
        void refreshBalances({ force: true });
        clearQuote();
      }
    } catch (error) {
      const { formatOnChainError } = await import('../../../shared/errors/onchain-error');
      props.onTransaction({
        status: 'failed',
        title: t('Failed'),
        description: formatOnChainError(error),
        trade: quote,
        type: 'swap',
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section
      class={`swap-layout${rankingVisible ? ' has-token-ranking' : ''}`}
      data-first-screen-state="swap-core-ready"
    >
      <div ref={bannerViewport.targetRef} class="swap-main-column">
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
          <SwapPanelView
            title={t('Swap tokens')}
            pay={{
              label: t('Pay'),
              name: 'solana-swap-pay-amount',
              amount: payAmount,
              token: toSolanaSwapTokenView(payToken),
              balance: formatTokenBalance(payBalance),
              hint: unwrapsFullWsolBalance ? t('WSOL to SOL unwraps the full WSOL balance.') : undefined,
              usdText: payUsdText,
              risk: riskView(payRisk, payToken ? riskLoadingByMint[payToken.mint] : false),
              readonly: unwrapsFullWsolBalance,
              onAmount: setPayAmount,
              onAmountIntent: preloadSolanaQuoteRuntime,
              onToken: () => dialogs.open({ kind: 'select', side: 'pay' }),
              onTokenIntent: preloadTokenSelector,
              onOpenRisk: () => dialogs.open({ kind: 'risk', side: 'pay' }),
              onQuick: unwrapsFullWsolBalance ? undefined : (percent) => {
                if (!payBalance || !payToken) return;
                const raw = (payBalance.raw * BigInt(percent)) / 100n;
                setPayAmount(formatSolanaUnits(raw, payToken.decimals));
              },
            }}
            receive={{
              label: t('Receive'),
              name: 'solana-swap-receive-amount',
              amount: receiveAmount,
              token: toSolanaSwapTokenView(receiveToken),
              balance: formatTokenBalance(receiveBalance),
              readonly: true,
              loading: quoteLoading,
              refreshing: quoteRefreshing,
              usdText: receiveUsdText,
              priceImpactText: priceImpactText ? `-${priceImpactText}` : undefined,
              priceImpactLevel: priceImpactLevel(quote?.priceImpactPct),
              risk: riskView(receiveRisk, receiveToken ? riskLoadingByMint[receiveToken.mint] : false),
              onAmount: setReceiveAmount,
              onToken: () => dialogs.open({ kind: 'select', side: 'receive' }),
              onTokenIntent: preloadTokenSelector,
              onOpenRisk: () => dialogs.open({ kind: 'risk', side: 'receive' }),
            }}
            submitAction={!props.walletAddress ? (
              <ConnectWalletButton
                presentation="swap"
                label={submitText}
                onClick={props.onConnectWallet}
              />
            ) : (
              <Button
                className="swap-cta"
                variant="primary"
                size="lg"
                block
                ariaLabel={submitText}
                disabled={submitDisabled}
                loading={submitting}
                onClick={submit}
              >
                {submitText}
              </Button>
            )}
            rankingVisible={rankingVisible}
            onToggleRanking={toggleRanking}
            error={quoteError || (shareLinkError ? t('Shared token link could not be opened. Showing your saved pair.') : '')}
            showDetails={showSwapDetails}
            details={
              SolanaTradeDetails ? (
                <SolanaTradeDetails
                  trade={quote}
                  tokenIn={payToken}
                  tokenOut={receiveToken}
                  tokens={tokens}
                  slippageBps={slippageBps}
                  slippageAuto={autoSlippage}
                  onEditSlippage={() => dialogs.open({ kind: 'settings' })}
                  onOpenRouteDetails={() => dialogs.open({ kind: 'route' })}
                />
              ) : null
            }
            onSwitchTokens={() => {
              const nextPayToken = receiveToken;
              const nextReceiveToken = payToken;
              catalog.choosePair(nextPayToken, nextReceiveToken);
              setPayAmount(receiveAmount);
              setReceiveAmount(payAmount);
              clearQuote();
            }}
            onSettings={() => dialogs.open({ kind: 'settings' })}
            onOpenHistory={props.onOpenHistory}
            onOpenChart={() => dialogs.open({ kind: 'chart' })}
          />
        </div>
      </div>
      {rankingVisible ? TokenRankingPanel ? (
        <TokenRankingPanel
          viewportRef={rankingViewport.targetRef}
          items={rankingItems}
          locale={props.locale ?? 'en-US'}
          loading={rankingLoading}
          error={rankingError}
          onRetry={retryRanking}
          onBuy={buyRankingToken}
        />
      ) : (
        <TokenRankingLoading viewportRef={rankingViewport.targetRef} />
      ) : null}
      <TokenDialogShell
        open={tokenDialogOpen}
        mode={manageOpen ? 'manage' : 'select'}
        title={selectorSide === 'pay' ? t('Select pay token') : t('Select receive token')}
        loading={manageOpen ? !SolanaManageTokensDialog : !SolanaTokenSelector}
        loadFailed={(manageOpen ? SolanaManageTokensDialogResource : SolanaTokenSelectorResource).status === 'error'}
        onRetryLoad={(manageOpen ? SolanaManageTokensDialogResource : SolanaTokenSelectorResource).retry}
        managedTokenCount={importedTokens.length}
        onClose={dialogs.close}
        onManage={selectorSide ? () => dialogs.open({ kind: 'manage' }) : undefined}
        onClear={clearImportedTokens}
      >
        {selectorSide && SolanaTokenSelector ? (
          <SolanaTokenSelector
            embedded
            open
            title={selectorSide === 'pay' ? t('Select pay token') : t('Select receive token')}
            selectedToken={selectorSide === 'pay' ? payToken : receiveToken}
            importedTokens={importedTokens}
            listedTokens={catalog.listedTokens}
            balances={balances}
            onClose={dialogs.close}
            onSelect={(token) => selectToken(selectorSide, token)}
            onImportToken={importToken}
            onManage={() => dialogs.open({ kind: 'manage' })}
          />
        ) : null}
        {manageOpen && SolanaManageTokensDialog ? (
          <SolanaManageTokensDialog
            embedded
            open
            tokens={importedTokens}
            onClose={dialogs.close}
            onClear={clearImportedTokens}
            onRemove={removeImportedToken}
          />
        ) : null}
      </TokenDialogShell>
      {SolanaSettingsDialog ? (
        <SolanaSettingsDialog
          open={settingsOpen}
          themeMode={props.themeMode}
          slippageBps={slippageBps}
          autoSlippageEnabled={autoSlippage}
          priorityLevel={priorityLevel}
          onClose={dialogs.close}
          onThemeChange={props.onThemeChange}
          onSlippage={setSlippageBps}
          onAutoSlippageChange={setAutoSlippage}
          onPriorityLevel={setPriorityLevel}
        />
      ) : null}
      {SolanaRiskDialog ? (
        <SolanaRiskDialog
          open={Boolean(riskSide)}
          token={riskToken}
          comparison={selectedRisk?.comparison}
          loading={selectedRiskLoading}
          onClose={dialogs.close}
          onRefresh={() => {
            if (!riskToken) return;
            setRiskLoadingByMint((state) => ({ ...state, [riskToken.mint]: true }));
            void fetchSolanaRiskAssessment(riskToken.mint, fetch, Number.MAX_SAFE_INTEGER)
              .then((risk) => setRiskByMint((state) => ({ ...state, [riskToken.mint]: risk })))
              .finally(() => setRiskLoadingByMint((state) => ({ ...state, [riskToken.mint]: false })));
          }}
        />
      ) : null}
      {SolanaSwapChartDialog ? (
        <SolanaSwapChartDialog open={chartOpen} tokenIn={payToken} tokenOut={receiveToken} onClose={dialogs.close} />
      ) : null}
      {SolanaRouteDetailsDialog ? (
        <SolanaRouteDetailsDialog open={routeDetailsOpen} routePlan={quote?.routePlan} tokens={tokens} onClose={dialogs.close} />
      ) : null}
    </section>
  );
}
