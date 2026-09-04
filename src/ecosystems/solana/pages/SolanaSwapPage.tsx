import type { Connection } from '@solana/web3.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SwapPanelView } from '../../../shared/components/swap/SwapPanelView';
import { SwapBannerPlaceholder } from '../../../shared/components/swap/SwapBannerPlaceholder';
import { TokenDialogShell } from '../../../shared/components/swap/TokenDialogShell';
import { ConnectWalletButton } from '../../../shared/components/wallet/WalletActionButton';
import { Button } from '../../../shared/components/Button';
import type { ActiveStaticBanner, ActiveStaticTokenRankingItem } from '../../../shared/static-data';
import { readTokenRankingVisibility, writeTokenRankingVisibility } from '../../../shared/token-ranking/visibility';
import { logDevEvent } from '../../../shared/debug/dev-event-log';
import { formatBalanceAmount, formatUsdAmount } from '../../../shared/format/number';
import { useLazyComponent } from '../../../shared/hooks/useLazyComponent';
import {
  useFirstScreenIdleReady,
  useNearViewportReady,
} from '../../../shared/hooks/use-first-screen-idle-ready';
import { t, type Locale } from '../../../shared/i18n';
import type { RefreshTask } from '../../../shared/scheduler/global-refresh-scheduler';
import { ANNOUNCEMENT_IDLE_MIN_DELAY_MS } from '../../../shared/scheduler/idle-timing';
import { parseSolanaUnits, formatSolanaUnits } from '../domains/amount';
import { getSolanaTokenIdentityKey } from '../domains/address';
import { SOLANA_CHAIN_ID, SOL_NATIVE_TOKEN_ID, WSOL_MINT } from '../domains/config';
import { loadSolanaSdkModule } from '../domains/sdk-runtime';
import type { SolanaQuoteRequest } from '../domains/quote';
import { readSolanaCustomTokens } from '../domains/custom-tokens';
import { getSolanaTokenList, isSolanaCommonToken } from '../domains/token-list';
import {
  applySolanaTokenPairSelection,
  resolveStoredSolanaTokenSelection,
  storeSolanaTokenSelection,
  type SolanaTokenBalanceInfo,
} from '../domains/token-selection';
import type { SolanaRiskComparison } from '../domains/risk';
import type { SolanaPriorityLevel, SolanaToken, SolanaTrade } from '../domains/types';
import {
  sendSolanaTransaction,
  type SolanaWalletProvider,
} from '../domains/wallet';
import { isSolanaWrapPair } from '../domains/wrap-pair';
import { formatSolanaPriceImpactPercent } from '../components/solana-price-impact';
import { toSolanaRiskView, toSolanaSwapTokenView } from '../components/solana-swap-page-adapters';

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
type TokenDialogState =
  | { mode: 'select'; side: TokenSide }
  | { mode: 'manage' };

const DEFAULT_SLIPPAGE_BPS = 500;
const SOLANA_QUOTE_DEBOUNCE_MS = 350;
const SOLANA_QUOTE_REFRESH_INTERVAL_MS = 1500;
const SOLANA_PRICE_REFRESH_INTERVAL_MS = 15_000;
const SOLANA_BALANCE_READ_DEDUPE_MS = 1500;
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
const writeSolanaCustomTokens = async (storage: Storage, account: string, tokens: SolanaToken[]) => (
  (await import('../domains/custom-token-writer')).writeSolanaCustomTokens(storage, account, tokens)
);
type BannerFeature = typeof import('../../../shared/components/swap/banner-feature');
type TokenRankingFeature = typeof import('../../../shared/token-ranking/token-ranking-feature');
type SolanaRankingPurchaseRuntime = typeof import('../domains/ranking-purchase');
let bannerFeaturePromise: Promise<BannerFeature> | undefined;
let tokenRankingFeaturePromise: Promise<TokenRankingFeature> | undefined;
let solanaRankingPurchaseRuntimePromise: Promise<SolanaRankingPurchaseRuntime> | undefined;
const loadSolanaQuoteRuntime = () => import('../domains/quote');
const preloadSolanaQuoteRuntime = () => loadSolanaQuoteRuntime().catch(() => undefined);

function loadBannerFeature(): Promise<BannerFeature> {
  bannerFeaturePromise ??= import('../../../shared/components/swap/banner-feature').catch((error) => {
    bannerFeaturePromise = undefined;
    throw error;
  });
  return bannerFeaturePromise;
}

function loadTokenRankingFeature(): Promise<TokenRankingFeature> {
  tokenRankingFeaturePromise ??= import('../../../shared/token-ranking/token-ranking-feature').catch((error) => {
    tokenRankingFeaturePromise = undefined;
    throw error;
  });
  return tokenRankingFeaturePromise;
}

function loadSolanaRankingPurchaseRuntime(): Promise<SolanaRankingPurchaseRuntime> {
  solanaRankingPurchaseRuntimePromise ??= import('../domains/ranking-purchase').catch((error) => {
    solanaRankingPurchaseRuntimePromise = undefined;
    throw error;
  });
  return solanaRankingPurchaseRuntimePromise;
}

const loadSwapBanner = () => loadBannerFeature().then((module) => module.SwapBanner);
const loadTokenRankingPanel = () => Promise.all([
  loadTokenRankingFeature(),
  loadSolanaRankingPurchaseRuntime(),
]).then(([module]) => module.TokenRankingPanel);
let solanaStaticDataRuntimePromise: Promise<typeof import('../domains/static-data')> | undefined;
let solanaBalanceRuntimePromise: Promise<typeof import('../domains/balances')> | undefined;

function loadSolanaStaticDataRuntime() {
  solanaStaticDataRuntimePromise ??= import('../domains/static-data').catch((error) => {
    solanaStaticDataRuntimePromise = undefined;
    throw error;
  });
  return solanaStaticDataRuntimePromise;
}

function resolveSolanaConnection(props: Pick<SolanaSwapPageProps, 'connection' | 'getConnection'>): Promise<Connection> {
  if (props.connection) return Promise.resolve(props.connection);
  if (props.getConnection) return props.getConnection();
  return Promise.reject(new Error('Solana connection is unavailable'));
}

function loadSolanaBalanceRuntime() {
  solanaBalanceRuntimePromise ??= loadSolanaSdkModule(() => import('../domains/balances')).catch((error) => {
    solanaBalanceRuntimePromise = undefined;
    throw error;
  });
  return solanaBalanceRuntimePromise;
}

function registerSolanaRefreshTask(task: RefreshTask): () => void {
  let active = true;
  let unregister: (() => void) | undefined;
  void import('../../../shared/scheduler/global-refresh-scheduler')
    .then(({ globalRefreshScheduler }) => {
      if (!active) return;
      const handle = globalRefreshScheduler.register(task);
      unregister = () => handle.unregister();
    })
    .catch(() => undefined);
  return () => {
    active = false;
    unregister?.();
  };
}

function fetchSolanaTokenRiskComparisonCached(mint: string, fetcher?: typeof fetch, now?: number): Promise<SolanaRiskComparison> {
  return import('../domains/risk-cache').then((module) => module.fetchSolanaTokenRiskComparisonCached(mint, fetcher, now));
}

interface ActiveSolanaQuoteRequest {
  key: string;
  request: SolanaQuoteRequest;
  outputToken: SolanaToken;
}

type SolanaBalanceMap = Record<string, SolanaTokenBalanceInfo>;

interface SolanaBalanceCacheEntry {
  expiresAt: number;
  promise: Promise<SolanaBalanceMap>;
}

interface SolanaBalanceReadOptions {
  force?: boolean;
}

const solanaBalanceCache = new Map<string, SolanaBalanceCacheEntry>();
const solanaConnectionIds = new WeakMap<object, number>();
let nextSolanaConnectionId = 1;

function tokenKey(token: SolanaToken): string {
  return getSolanaTokenIdentityKey(token.mint);
}

function tokenListSignature(tokens: SolanaToken[]): string {
  return tokens
    .map((token) => [
      tokenKey(token),
      token.symbol,
      token.name,
      token.decimals,
      token.logoUrl ?? '',
      token.importedAt ?? '',
      token.isToken2022 ? 'token2022' : '',
    ].join(':'))
    .join('|');
}

function readInitialImportedTokens(walletAddress: string | undefined): SolanaToken[] {
  return walletAddress && typeof window !== 'undefined'
    ? readSolanaCustomTokens(window.localStorage, walletAddress)
    : [];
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

function formatTokenAmount(raw: string | undefined, token: SolanaToken | undefined): string {
  if (!raw || !token) return '';
  return formatSolanaUnits(BigInt(raw), token.decimals);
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

function toSolanaUsdPriceMap(prices: Record<string, { usdPrice: number }>): Record<string, number> {
  return Object.fromEntries(Object.entries(prices).map(([mint, price]) => [mint, price.usdPrice]));
}

function solanaConnectionCacheKey(connection: Connection): string {
  const endpoint = (connection as { rpcEndpoint?: string }).rpcEndpoint;
  if (endpoint) return endpoint;
  const objectConnection = connection as object;
  let id = solanaConnectionIds.get(objectConnection);
  if (!id) {
    id = nextSolanaConnectionId;
    nextSolanaConnectionId += 1;
    solanaConnectionIds.set(objectConnection, id);
  }
  return `connection:${id}`;
}

function solanaBalanceReadCacheKey(
  connection: Connection,
  walletAddress: string,
  tokensBalanceKey: string,
): string {
  return [
    solanaConnectionCacheKey(connection),
    walletAddress,
    tokensBalanceKey,
  ].join('|');
}

function readSolanaBalancesDeduped(
  connection: Connection,
  runtime: typeof import('../domains/balances'),
  walletAddress: string,
  balanceTokens: SolanaToken[],
  tokensBalanceKey: string,
  options: SolanaBalanceReadOptions = {},
): Promise<SolanaBalanceMap> {
  const cacheKey = solanaBalanceReadCacheKey(connection, walletAddress, tokensBalanceKey);
  const now = Date.now();
  const cached = solanaBalanceCache.get(cacheKey);
  if (!options.force && cached && cached.expiresAt > now) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('balance', 'solana:read:deduped', {
        walletAddress,
        tokens: balanceTokens.length,
        tokensBalanceKey,
      });
    }
    return cached.promise;
  }

  if (__DEV_EVENT_LOG__) {
    logDevEvent('balance', options.force ? 'solana:read:force-start' : 'solana:read:start', {
      endpoint: solanaConnectionCacheKey(connection),
      walletAddress,
      tokens: balanceTokens.length,
      tokensBalanceKey,
    });
  }

  const promise = Promise.allSettled([
    runtime.readSolanaNativeBalance(connection, walletAddress),
    runtime.readSolanaTokenBalances(connection, walletAddress, balanceTokens),
  ]).then(([nativeResult, tokenBalancesResult]) => {
    const nextBalances = tokenBalancesResult.status === 'fulfilled' ? tokenBalancesResult.value : {};
    const balances = nativeResult.status !== 'fulfilled' ? nextBalances : {
      ...nextBalances,
      ...runtime.buildSolanaNativeBalanceMap(nativeResult.value),
    };
    if (__DEV_EVENT_LOG__) {
      logDevEvent('balance', 'solana:read:end', {
        walletAddress,
        balances: Object.keys(balances).length,
        nativeStatus: nativeResult.status,
        tokenStatus: tokenBalancesResult.status,
      });
    }
    return balances;
  });

  solanaBalanceCache.set(cacheKey, {
    expiresAt: now + SOLANA_BALANCE_READ_DEDUPE_MS,
    promise,
  });
  void promise.finally(() => {
    const active = solanaBalanceCache.get(cacheKey);
    if (active?.promise === promise) {
      active.expiresAt = Date.now() + SOLANA_BALANCE_READ_DEDUPE_MS;
    }
  });
  return promise;
}

function priceImpactLevel(priceImpactPct: string | undefined): 'low' | 'medium' | 'high' | undefined {
  const numeric = Math.abs(Number(priceImpactPct));
  if (!Number.isFinite(numeric)) return undefined;
  if (numeric >= 5) return 'high';
  if (numeric >= 1) return 'medium';
  return 'low';
}

export function SolanaSwapPage(props: SolanaSwapPageProps) {
  const [activeBanners, setActiveBanners] = useState<ActiveStaticBanner[]>();
  const [bannerLoading, setBannerLoading] = useState(true);
  const [bannerError, setBannerError] = useState('');
  const [bannerRetry, setBannerRetry] = useState(0);
  const activeBannersRef = useRef<ActiveStaticBanner[]>();
  const bannerAutoLoadedRef = useRef(false);
  const handledBannerRetryRef = useRef(0);
  const [primaryStaticContentReady, setPrimaryStaticContentReady] = useState(false);
  const [rankingItems, setRankingItems] = useState<ActiveStaticTokenRankingItem[]>([]);
  const [rankingLoading, setRankingLoading] = useState(true);
  const [rankingError, setRankingError] = useState('');
  const [rankingRetry, setRankingRetry] = useState(0);
  const handledRankingRetryRef = useRef(0);
  const [rankingVisible, setRankingVisible] = useState(() => readTokenRankingVisibility());
  const swapAnchorRef = useRef<HTMLDivElement>(null);
  const [importedTokens, setImportedTokens] = useState<SolanaToken[]>(() => readInitialImportedTokens(props.walletAddress));
  const [listedTokens, setListedTokens] = useState<SolanaToken[]>([]);
  const [importedTokensWalletAddress, setImportedTokensWalletAddress] = useState<string | undefined>(() => props.walletAddress);
  const tokens = useMemo(() => getSolanaTokenList(importedTokens, [], listedTokens), [importedTokens, listedTokens]);
  const restoredPair = useMemo(() => resolveStoredSolanaTokenSelection(tokens, undefined, props.walletAddress), [tokens, props.walletAddress]);
  const [payToken, setPayToken] = useState<SolanaToken | undefined>(() => restoredPair.payToken);
  const [receiveToken, setReceiveToken] = useState<SolanaToken | undefined>(() => restoredPair.receiveToken);
  const [tokenSelectionReady, setTokenSelectionReady] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [balances, setBalances] = useState<Record<string, SolanaTokenBalanceInfo>>({});
  const [quote, setQuote] = useState<SolanaTrade>();
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteRefreshing, setQuoteRefreshing] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [pricesByMint, setPricesByMint] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [slippageBps, setSlippageBps] = useState(DEFAULT_SLIPPAGE_BPS);
  const [autoSlippage, setAutoSlippage] = useState(false);
  const [priorityLevel, setPriorityLevel] = useState<SolanaPriorityLevel>('medium');
  const [tokenDialogState, setTokenDialogState] = useState<TokenDialogState>();
  const selectorSide = tokenDialogState?.mode === 'select' ? tokenDialogState.side : undefined;
  const manageOpen = tokenDialogState?.mode === 'manage';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [riskSide, setRiskSide] = useState<TokenSide>();
  const [chartOpen, setChartOpen] = useState(false);
  const [routeDetailsOpen, setRouteDetailsOpen] = useState(false);
  const blockingModalOpen = Boolean(selectorSide)
    || manageOpen
    || settingsOpen
    || Boolean(riskSide)
    || chartOpen
    || routeDetailsOpen;
  const secondaryRuntimeReady = useFirstScreenIdleReady();
  const bannerAutoLoadReady = useFirstScreenIdleReady(
    primaryStaticContentReady,
    ANNOUNCEMENT_IDLE_MIN_DELAY_MS,
  );
  const bannerViewport = useNearViewportReady<HTMLDivElement>(true, '300px 0px');
  const rankingViewport = useNearViewportReady(rankingVisible);
  const SwapBanner = useLazyComponent(bannerViewport.ready, loadSwapBanner);
  const [riskByMint, setRiskByMint] = useState<Record<string, SolanaRiskComparison>>({});
  const [riskLoadingByMint, setRiskLoadingByMint] = useState<Record<string, boolean>>({});
  const SolanaTokenSelector = useLazyComponent(Boolean(selectorSide), loadSolanaTokenSelector);
  const SolanaManageTokensDialog = useLazyComponent(
    manageOpen || (Boolean(selectorSide) && Boolean(SolanaTokenSelector)),
    loadSolanaManageTokensDialog,
  );
  const SolanaSettingsDialog = useLazyComponent(settingsOpen, loadSolanaSettingsDialog);
  const SolanaRiskDialog = useLazyComponent(Boolean(riskSide), loadSolanaRiskDialog);
  const SolanaSwapChartDialog = useLazyComponent(chartOpen, loadSolanaSwapChartDialog);
  const SolanaRouteDetailsDialog = useLazyComponent(routeDetailsOpen, loadSolanaRouteDetailsDialog);
  const TokenRankingPanel = useLazyComponent(
    rankingVisible && secondaryRuntimeReady && rankingViewport.ready,
    loadTokenRankingPanel,
  );
  const quoteRequestRef = useRef<ActiveSolanaQuoteRequest>();
  const quoteRef = useRef<SolanaTrade>();
  const quoteKeyRef = useRef('');
  const quoteInFlightKeyRef = useRef('');
  const quoteRefreshingKeyRef = useRef('');
  const balanceRequestIdRef = useRef(0);
  const balanceMountedRef = useRef(true);
  const submittingRef = useRef(false);
  const tokenSelectionTouchedRef = useRef(false);
  const tokensBalanceKey = useMemo(() => tokens.map((token) => `${tokenKey(token)}:${token.decimals}:${token.isToken2022 ? '1' : '0'}`).join('|'), [tokens]);
  const balanceTokens = useMemo(() => tokens, [tokensBalanceKey]);

  useEffect(() => {
    props.onBlockingModalChange?.(blockingModalOpen);
  }, [blockingModalOpen, props.onBlockingModalChange]);

  useEffect(() => () => props.onBlockingModalChange?.(false), [props.onBlockingModalChange]);

  const handlePrimaryStaticContentReady = useCallback(() => {
    setPrimaryStaticContentReady(true);
    props.onPrimaryStaticContentReady?.();
  }, [props.onPrimaryStaticContentReady]);
  const rawPayAmount = parseAmount(payAmount, payToken);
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
  const activeQuoteRequest = useMemo<ActiveSolanaQuoteRequest | undefined>(() => {
    if (!rawPayAmount || rawPayAmount <= 0n || !payToken || !receiveToken) return undefined;
    if (isSolanaWrapPair(payToken.mint, receiveToken.mint)) return undefined;
    const rawAmount = rawPayAmount.toString();
    return {
      key: [
        payToken.mint,
        receiveToken.mint,
        rawAmount,
        slippageBps,
        autoSlippage ? 'auto' : 'manual',
        payToken.isToken2022 ? 'in-token2022' : '',
        receiveToken.isToken2022 ? 'out-token2022' : '',
      ].join('|'),
      outputToken: receiveToken,
      request: {
        inputMint: payToken.mint,
        outputMint: receiveToken.mint,
        rawAmount,
        slippageBps,
        dynamicSlippage: autoSlippage,
        inputToken: payToken,
        outputToken: receiveToken,
        hasToken2022: payToken.isToken2022 || receiveToken.isToken2022 ? true : undefined,
      },
    };
  }, [autoSlippage, payToken, rawPayAmount, receiveToken, slippageBps]);
  quoteRequestRef.current = activeQuoteRequest;

  useEffect(() => {
    if (!bannerViewport.ready) return undefined;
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
  }, [bannerViewport.ready]);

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
    () => tokens.map((token) => token.mint).sort().join('|'),
    [tokens],
  );

  useEffect(() => {
    if (!rankingVisible || !secondaryRuntimeReady || !rankingViewport.ready) {
      setRankingLoading(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    const refreshPayload = rankingRetry > handledRankingRetryRef.current;
    if (refreshPayload) handledRankingRetryRef.current = rankingRetry;
    setRankingLoading(true);
    setRankingError('');
    const visibleTokenAddresses = new Set(rankingTokenKey ? rankingTokenKey.split('|') : []);
    void loadTokenRankingFeature()
      .then(async (runtime) => {
        const input = { chainId: SOLANA_CHAIN_ID, visibleTokenAddresses, signal: controller.signal };
        const cachedItems = await runtime.loadCachedActiveTokenRankings(input);
        if (active && cachedItems.length > 0) {
          setRankingItems(cachedItems);
          setRankingLoading(false);
        }
        return runtime.loadActiveTokenRankings({ ...input, refreshPayload });
      })
      .then((items) => {
        if (active) setRankingItems(items);
      })
      .catch(() => {
        if (active && !controller.signal.aborted) setRankingError(t('Failed to load token rankings'));
      })
      .finally(() => {
        if (active) setRankingLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [rankingRetry, rankingTokenKey, rankingVisible, rankingViewport.ready, secondaryRuntimeReady]);

  useEffect(() => {
    if (!secondaryRuntimeReady && !selectorSide) return undefined;
    let active = true;
    void loadSolanaStaticDataRuntime()
      .then((runtime) => runtime.loadCachedSolanaStaticTokens())
      .then((nextTokens) => {
        if (active) setListedTokens((current) => (
          tokenListSignature(current) === tokenListSignature(nextTokens) ? current : nextTokens
        ));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [secondaryRuntimeReady, Boolean(selectorSide)]);

  useEffect(() => {
    if (!selectorSide) return;
    const controller = new AbortController();
    let active = true;
    void loadSolanaStaticDataRuntime()
      .then((runtime) => runtime.refreshSolanaStaticTokens({ signal: controller.signal }))
      .then((nextTokens) => {
        if (active) setListedTokens((current) => (
          tokenListSignature(current) === tokenListSignature(nextTokens) ? current : nextTokens
        ));
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [Boolean(selectorSide)]);

  const refreshBalances = useCallback(async (options: SolanaBalanceReadOptions = {}) => {
    const requestId = balanceRequestIdRef.current + 1;
    balanceRequestIdRef.current = requestId;
    if (!props.walletAddress) {
      setBalances({});
      return;
    }
    if (importedTokensWalletAddress !== props.walletAddress) return;

    try {
      const [connection, balanceRuntime] = await Promise.all([
        resolveSolanaConnection(props),
        loadSolanaBalanceRuntime(),
      ]);
      const nextBalances = await readSolanaBalancesDeduped(
        connection,
        balanceRuntime,
        props.walletAddress,
        balanceTokens,
        tokensBalanceKey,
        options,
      );
      if (!balanceMountedRef.current || balanceRequestIdRef.current !== requestId) return;
      setBalances(nextBalances);
    } catch {
      if (!balanceMountedRef.current || balanceRequestIdRef.current !== requestId || options.force) return;
      setBalances({});
    }
  }, [balanceTokens, importedTokensWalletAddress, props.connection, props.getConnection, props.walletAddress, tokensBalanceKey]);

  useEffect(() => () => {
    balanceMountedRef.current = false;
    balanceRequestIdRef.current += 1;
  }, []);

  useEffect(() => {
    tokenSelectionTouchedRef.current = false;
    setTokenSelectionReady(false);
    const nextImportedTokens = props.walletAddress
      ? readSolanaCustomTokens(localStorage, props.walletAddress)
      : [];
    setImportedTokens((current) => (
      tokenListSignature(current) === tokenListSignature(nextImportedTokens) ? current : nextImportedTokens
    ));
    setImportedTokensWalletAddress(props.walletAddress);
  }, [props.walletAddress]);

  useEffect(() => {
    if (importedTokensWalletAddress !== props.walletAddress) return;
    if (!tokenSelectionTouchedRef.current) {
      setPayToken(restoredPair.payToken);
      setReceiveToken(restoredPair.receiveToken);
    } else {
      setPayToken((current) => current ? tokens.find((token) => tokenKey(token) === tokenKey(current)) ?? current : restoredPair.payToken);
      setReceiveToken((current) => current ? tokens.find((token) => tokenKey(token) === tokenKey(current)) ?? current : restoredPair.receiveToken);
    }
    setTokenSelectionReady(true);
  }, [importedTokensWalletAddress, props.walletAddress, restoredPair.payToken, restoredPair.receiveToken, tokens]);

  useEffect(() => {
    if (!tokenSelectionReady || importedTokensWalletAddress !== props.walletAddress || !payToken || !receiveToken) return;
    storeSolanaTokenSelection(payToken, receiveToken, undefined, props.walletAddress);
  }, [importedTokensWalletAddress, payToken, props.walletAddress, receiveToken, tokenSelectionReady]);

  useEffect(() => {
    const unresolvedTokens = [payToken, receiveToken]
      .filter((token): token is SolanaToken => Boolean(
        token &&
        !token.isNative &&
        !isSolanaCommonToken(token.mint) &&
        token.isToken2022 === undefined,
      ));
    if (unresolvedTokens.length === 0) return undefined;

    let active = true;
    for (const token of unresolvedTokens) {
      void import('../domains/mint-program')
        .then((runtime) => runtime.isSolanaToken2022MintLite(token.mint))
        .then((isToken2022) => {
          if (!active) return;
          const enrich = (current: SolanaToken | undefined) => (
            current?.mint === token.mint ? { ...current, isToken2022 } : current
          );
          setPayToken(enrich);
          setReceiveToken(enrich);
          setImportedTokens((current) => {
            let changed = false;
            const next = current.map((item) => {
              if (item.mint !== token.mint || item.isToken2022 === isToken2022) return item;
              changed = true;
              return { ...item, isToken2022 };
            });
            return changed ? next : current;
          });
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [payToken, receiveToken]);

  useEffect(() => {
    void refreshBalances();
  }, [refreshBalances]);

  useEffect(() => {
    const watched = [payToken, receiveToken].filter(Boolean) as SolanaToken[];
    for (const token of watched) {
      if (token.isNative || token.mint === SOL_NATIVE_TOKEN_ID || isSolanaCommonToken(token.mint)) continue;
      const mint = token.mint;
      if (riskByMint[mint] || riskLoadingByMint[mint]) continue;
      setRiskLoadingByMint((state) => ({ ...state, [mint]: true }));
      void fetchSolanaTokenRiskComparisonCached(mint)
        .then((risk) => setRiskByMint((state) => ({ ...state, [mint]: risk })))
        .finally(() => setRiskLoadingByMint((state) => ({ ...state, [mint]: false })));
    }
  }, [payToken, receiveToken, riskByMint, riskLoadingByMint]);

  const runQuoteRequest = useCallback(async (mode: 'initial' | 'refresh') => {
    const active = quoteRequestRef.current;
    if (!active) return;
    const requestKey = active.key;
    if (quoteInFlightKeyRef.current === requestKey) return;
    quoteInFlightKeyRef.current = requestKey;
    if (mode === 'refresh') {
      quoteRefreshingKeyRef.current = requestKey;
      setQuoteRefreshing(true);
    }
    if (mode === 'initial' || !quoteRef.current) setQuoteLoading(true);
    if (mode === 'initial') setQuoteError('');

    try {
      const runtime = await loadSolanaQuoteRuntime();
      const trade = await runtime.fetchSolanaQuote(active.request);
      if (quoteRequestRef.current?.key !== requestKey) return;
      quoteRef.current = trade;
      quoteKeyRef.current = requestKey;
      setQuote(trade);
      setReceiveAmount(formatTokenAmount(trade.outputAmount, active.outputToken));
      setQuoteError('');
    } catch (error) {
      if (quoteRequestRef.current?.key !== requestKey) return;
      const hadCurrentQuote = Boolean(quoteRef.current && quoteKeyRef.current === requestKey);
      if (!hadCurrentQuote || mode === 'initial') {
        quoteRef.current = undefined;
        quoteKeyRef.current = '';
        setQuote(undefined);
        setReceiveAmount('');
      }
      setQuoteError(error instanceof Error ? error.message : t('No quote'));
    } finally {
      if (quoteInFlightKeyRef.current === requestKey) quoteInFlightKeyRef.current = '';
      if (mode === 'refresh' && quoteRefreshingKeyRef.current === requestKey) {
        quoteRefreshingKeyRef.current = '';
        setQuoteRefreshing(false);
      }
      if (quoteRequestRef.current?.key === requestKey) setQuoteLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!rawPayAmount || rawPayAmount <= 0n || !payToken || !receiveToken) {
      quoteRef.current = undefined;
      quoteKeyRef.current = '';
      quoteInFlightKeyRef.current = '';
      quoteRefreshingKeyRef.current = '';
      setQuote(undefined);
      setReceiveAmount('');
      setQuoteError('');
      setQuoteLoading(false);
      setQuoteRefreshing(false);
      return;
    }
    if (isSolanaWrapPair(payToken.mint, receiveToken.mint)) {
      quoteRef.current = undefined;
      quoteKeyRef.current = '';
      quoteInFlightKeyRef.current = '';
      quoteRefreshingKeyRef.current = '';
      setQuote(undefined);
      setReceiveAmount(formatSolanaUnits(rawPayAmount, receiveToken.decimals));
      setQuoteError('');
      setQuoteLoading(false);
      setQuoteRefreshing(false);
      return;
    }
    if (!activeQuoteRequest) return;

    let ignore = false;
    quoteRef.current = undefined;
    quoteKeyRef.current = '';
    quoteInFlightKeyRef.current = '';
    quoteRefreshingKeyRef.current = '';
    setQuote(undefined);
    setReceiveAmount('');
    setQuoteLoading(true);
    setQuoteRefreshing(false);
    setQuoteError('');
    const timeout = window.setTimeout(() => {
      if (!ignore) void runQuoteRequest('initial');
    }, SOLANA_QUOTE_DEBOUNCE_MS);

    return () => {
      ignore = true;
      window.clearTimeout(timeout);
    };
  }, [activeQuoteRequest, payToken, rawPayAmount, receiveToken, runQuoteRequest]);

  useEffect(() => {
    if (!activeQuoteRequest) return;
    return registerSolanaRefreshTask({
      id: 'solana-swap-quote-refresh',
      intervalMs: SOLANA_QUOTE_REFRESH_INTERVAL_MS,
      run: () => runQuoteRequest('refresh'),
      enabled: () => Boolean(quoteRequestRef.current),
      dependencyKey: () => quoteRequestRef.current?.key ?? '',
      visibleOnly: true,
      runImmediately: false,
      skipIfInFlight: true,
    });
  }, [activeQuoteRequest, runQuoteRequest]);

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

  const persistTokenSelection = useCallback((nextPayToken: SolanaToken | undefined, nextReceiveToken: SolanaToken | undefined) => {
    if (!tokenSelectionReady || importedTokensWalletAddress !== props.walletAddress || !nextPayToken || !nextReceiveToken) return;
    storeSolanaTokenSelection(nextPayToken, nextReceiveToken, undefined, props.walletAddress);
  }, [importedTokensWalletAddress, props.walletAddress, tokenSelectionReady]);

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
      setQuoteError(t('This ranked token is unavailable on the current network.'));
      return;
    }
    tokenSelectionTouchedRef.current = true;
    setPayToken(pair.payToken);
    setReceiveToken(pair.receiveToken);
    persistTokenSelection(pair.payToken, pair.receiveToken);
    setPayAmount('');
    setReceiveAmount('');
    setQuote(undefined);
    setQuoteError('');
    const scrollToSwap = () => swapAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(scrollToSwap);
    else window.setTimeout(scrollToSwap, 0);
  };

  const selectToken = (side: TokenSide, token: SolanaToken) => {
    tokenSelectionTouchedRef.current = true;
    const next = applySolanaTokenPairSelection({ payToken, receiveToken }, side, token);
    setPayToken(next.payToken);
    setReceiveToken(next.receiveToken);
    persistTokenSelection(next.payToken, next.receiveToken);
    setTokenDialogState(undefined);
    setQuote(undefined);
    setReceiveAmount('');
  };

  const importToken = async (token: SolanaToken) => {
    if (!props.walletAddress) return { ok: false as const, reason: 'unavailable' as const };
    const result = await writeSolanaCustomTokens(localStorage, props.walletAddress, [
      token,
      ...importedTokens.filter((item) => tokenKey(item) !== tokenKey(token)),
    ]);
    if (result.ok) setImportedTokens(result.tokens);
    return result;
  };

  const removeImportedToken = async (token: SolanaToken) => {
    if (!props.walletAddress) return;
    const result = await writeSolanaCustomTokens(localStorage, props.walletAddress, importedTokens.filter((item) => tokenKey(item) !== tokenKey(token)));
    if (result.ok) setImportedTokens(result.tokens);
  };

  const clearImportedTokens = async () => {
    if (!props.walletAddress) return;
    const result = await writeSolanaCustomTokens(localStorage, props.walletAddress, []);
    if (result.ok) setImportedTokens(result.tokens);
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
      const connection = await resolveSolanaConnection(props);
      let signature: string;
      let type: 'swap' | 'wrap' | 'unwrap' = 'swap';
      const submittedTrade = quote ?? {
        inputToken: payToken,
        outputToken: receiveToken,
        inputAmount: rawPayAmount.toString(),
        outputAmount: parseSolanaUnits(receiveAmount || '0', receiveToken.decimals).toString(),
      };
      if (isSolanaWrapPair(payToken.mint, receiveToken.mint)) {
        const wrapRuntime = await loadSolanaSdkModule(() => import('../domains/wrap'));
        type = payToken.mint === SOL_NATIVE_TOKEN_ID ? 'wrap' : 'unwrap';
        const transaction = type === 'wrap'
          ? await wrapRuntime.createWrapSolTransaction(connection, props.walletAddress, rawPayAmount)
          : await wrapRuntime.createUnwrapSolTransaction(connection, props.walletAddress);
        signature = await sendSolanaTransaction(props.provider, transaction, connection, {
          onSubmitted: (submittedSignature) => {
            props.onTransaction({ status: 'submitted', title: t('Submitted'), signature: submittedSignature, trade: submittedTrade, type });
            void refreshBalances({ force: true });
          },
        });
      } else {
        if (!quote?.quoteResponse) throw new Error(t('No quote'));
        const swapRuntime = await loadSolanaSdkModule(() => import('../domains/swap'));
        signature = await swapRuntime.executeSolanaSwap({
          quoteResponse: quote.quoteResponse,
          userPublicKey: props.walletAddress,
          inputMint: payToken.mint,
          outputMint: receiveToken.mint,
          priorityLevel,
          dynamicSlippage: autoSlippage,
          hasToken2022: Boolean(quote.hasToken2022 || payToken.isToken2022 || receiveToken.isToken2022),
          connection,
          provider: props.provider,
          sendTransaction: (provider, transaction, connection) => sendSolanaTransaction(provider, transaction, connection, {
            onSubmitted: (submittedSignature) => {
              props.onTransaction({ status: 'submitted', title: t('Submitted'), signature: submittedSignature, trade: submittedTrade, type });
              void refreshBalances({ force: true });
            },
          }),
        });
      }
      props.onTransaction({ status: 'success', title: t('Success'), signature, trade: submittedTrade, type });
      void refreshBalances({ force: true });
      setQuote(undefined);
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
              onRetry={() => setBannerRetry((current) => current + 1)}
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
          risk: toSolanaRiskView(payRisk, payToken ? riskLoadingByMint[payToken.mint] : false),
          readonly: unwrapsFullWsolBalance,
          onAmount: setPayAmount,
          onAmountIntent: preloadSolanaQuoteRuntime,
          onToken: () => setTokenDialogState({ mode: 'select', side: 'pay' }),
          onTokenIntent: preloadTokenSelector,
          onOpenRisk: () => setRiskSide('pay'),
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
          risk: toSolanaRiskView(receiveRisk, receiveToken ? riskLoadingByMint[receiveToken.mint] : false),
          onAmount: setReceiveAmount,
          onToken: () => setTokenDialogState({ mode: 'select', side: 'receive' }),
          onTokenIntent: preloadTokenSelector,
          onOpenRisk: () => setRiskSide('receive'),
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
        error={quoteError}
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
              onEditSlippage={() => setSettingsOpen(true)}
              onOpenRouteDetails={() => setRouteDetailsOpen(true)}
            />
          ) : null
        }
        onSwitchTokens={() => {
          tokenSelectionTouchedRef.current = true;
          const nextPayToken = receiveToken;
          const nextReceiveToken = payToken;
          setPayToken(nextPayToken);
          setReceiveToken(nextReceiveToken);
          persistTokenSelection(nextPayToken, nextReceiveToken);
          setPayAmount(receiveAmount);
          setReceiveAmount(payAmount);
          setQuote(undefined);
        }}
        onSettings={() => setSettingsOpen(true)}
        onOpenHistory={props.onOpenHistory}
        onOpenChart={() => setChartOpen(true)}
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
          onRetry={() => setRankingRetry((current) => current + 1)}
          onBuy={buyRankingToken}
        />
      ) : (
        <section ref={rankingViewport.targetRef} class="token-ranking-panel token-ranking-lazy-placeholder" />
      ) : null}
      <TokenDialogShell
        open={Boolean(tokenDialogState)}
        mode={manageOpen ? 'manage' : 'select'}
        title={selectorSide === 'pay' ? t('Select pay token') : t('Select receive token')}
        loading={manageOpen ? !SolanaManageTokensDialog : !SolanaTokenSelector}
        managedTokenCount={importedTokens.length}
        onClose={() => setTokenDialogState(undefined)}
        onManage={selectorSide ? () => setTokenDialogState({ mode: 'manage' }) : undefined}
        onClear={clearImportedTokens}
      >
        {selectorSide && SolanaTokenSelector ? (
          <SolanaTokenSelector
            embedded
            open
            title={selectorSide === 'pay' ? t('Select pay token') : t('Select receive token')}
            selectedToken={selectorSide === 'pay' ? payToken : receiveToken}
            importedTokens={importedTokens}
            listedTokens={listedTokens}
            balances={balances}
            onClose={() => setTokenDialogState(undefined)}
            onSelect={(token) => selectToken(selectorSide, token)}
            onImportToken={importToken}
            onManage={() => setTokenDialogState({ mode: 'manage' })}
          />
        ) : null}
        {manageOpen && SolanaManageTokensDialog ? (
          <SolanaManageTokensDialog
            embedded
            open
            tokens={importedTokens}
            onClose={() => setTokenDialogState(undefined)}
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
          onClose={() => setSettingsOpen(false)}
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
          comparison={selectedRisk}
          loading={selectedRiskLoading}
          onClose={() => setRiskSide(undefined)}
          onRefresh={() => {
            if (!riskToken) return;
            setRiskLoadingByMint((state) => ({ ...state, [riskToken.mint]: true }));
            void fetchSolanaTokenRiskComparisonCached(riskToken.mint, fetch, Number.MAX_SAFE_INTEGER)
              .then((risk) => setRiskByMint((state) => ({ ...state, [riskToken.mint]: risk })))
              .finally(() => setRiskLoadingByMint((state) => ({ ...state, [riskToken.mint]: false })));
          }}
        />
      ) : null}
      {SolanaSwapChartDialog ? (
        <SolanaSwapChartDialog open={chartOpen} tokenIn={payToken} tokenOut={receiveToken} onClose={() => setChartOpen(false)} />
      ) : null}
      {SolanaRouteDetailsDialog ? (
        <SolanaRouteDetailsDialog open={routeDetailsOpen} routePlan={quote?.routePlan} tokens={tokens} onClose={() => setRouteDetailsOpen(false)} />
      ) : null}
    </section>
  );
}
