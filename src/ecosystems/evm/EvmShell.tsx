import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { readStoredChainId, storeChainId } from './chain-persistence';
import { getSelectableChains, isSelectableChainId, SUPPORTED_CHAINS } from './config/chains';
import { routeFromLocation } from '../../app/router';
import {
  replaceSwapNetworkUrl,
  swapNetworkForEvmChain,
  swapNetworkFromPath,
  swapPathForNetwork,
} from '../../app/swap-share-url';
import type { AppRoute } from '../../app/routes';
import type { TradeRecord } from './domains/history/trade-history';
import { getStoredLocale, initLocale, setLocale, t, type Locale } from '../../shared/i18n';
import { loadLocaleMessages, type LocaleMessageModule } from '../../shared/i18n/locale-loader';
import { applyTheme, getStoredTheme, storeTheme, type ThemeMode } from '../../shared/theme/theme';
import {
  clearStoredWalletId,
  getStoredWalletId,
  storeWalletConnectionHint,
} from './domains/wallet/wallet-persistence';
import type { WalletId, WalletState, WalletTarget } from './domains/wallet/wallet-types';
import { readWalletChainId } from './domains/wallet/wallet-network';
import { discardCachedLimitSession, useLimitWalletSession } from './domains/limit-orders/wallet-session';
import { useLazyComponent } from '../../shared/hooks/useLazyComponent';
import { BrandLoader } from '../../shared/components/BrandLoader';
import type { SiteFooterNodeStatus } from '../../shared/components/SiteFooter';
import { useTxNotifications } from './domains/tx/use-tx-notifications';
import { AppHeader } from './layout/AppHeader';
import type { SelectableNetwork } from '../../config/networks';
import { useFirstScreenIdleReady } from '../../shared/hooks/use-first-screen-idle-ready';
import { ANNOUNCEMENT_IDLE_MIN_DELAY_MS } from '../../shared/scheduler/idle-timing';
import {
  loadEvmChainFeatureProfiles,
  type EvmFeatureProfileKey,
} from './config/chain-feature-profiles';
import type { EvmRoutePreloadResult } from './evm-route-bootstrap';
import {
  LIQUIDITY_FEATURE_PROFILES,
  swapFeatureProfilesForChain,
} from './feature-gates';

const importSwapPage = () => import('./features/swap/page/SwapPage').then((module) => module.SwapPage);
type SwapPageComponent = Awaited<ReturnType<typeof importSwapPage>>;
type LiquidityPageComponent = typeof import('./features/liquidity/page/LiquidityPage').LiquidityPage;
type TransactionRecordsPageComponent = typeof import('../../shared/transaction-records/TransactionRecordsPage').TransactionRecordsPage;
let swapPagePromise: ReturnType<typeof importSwapPage> | undefined;
let liquidityPagePromise: Promise<LiquidityPageComponent> | undefined;
let transactionRecordsPagePromise: Promise<TransactionRecordsPageComponent> | undefined;
let loadedSwapPage: SwapPageComponent | undefined;
let loadedLiquidityPage: LiquidityPageComponent | undefined;
let loadedTransactionRecordsPage: TransactionRecordsPageComponent | undefined;
const loadSwapPage = () => {
  swapPagePromise ??= importSwapPage()
    .then((component) => {
      loadedSwapPage = component;
      return component;
    })
    .catch((error) => {
      swapPagePromise = undefined;
      throw error;
    });
  return swapPagePromise;
};
const loadLiquidityPage = () => {
  liquidityPagePromise ??= import('./features/liquidity/page/LiquidityPage')
    .then((module) => {
      loadedLiquidityPage = module.LiquidityPage;
      return module.LiquidityPage;
    })
    .catch((error) => {
      liquidityPagePromise = undefined;
      throw error;
    });
  return liquidityPagePromise;
};
const loadTransactionRecordsPage = () => {
  transactionRecordsPagePromise ??= import('../../shared/transaction-records/TransactionRecordsPage')
    .then((module) => {
      loadedTransactionRecordsPage = module.TransactionRecordsPage;
      return module.TransactionRecordsPage;
    })
    .catch((error) => {
      transactionRecordsPagePromise = undefined;
      throw error;
    });
  return transactionRecordsPagePromise;
};

export function primeInitialEvmRoute(result: EvmRoutePreloadResult): void {
  if (result.id === 'liquidity') {
    loadedLiquidityPage = result.component;
    liquidityPagePromise = Promise.resolve(result.component);
    return;
  }
  if (result.id === 'transactions') {
    loadedTransactionRecordsPage = result.component;
    transactionRecordsPagePromise = Promise.resolve(result.component);
    return;
  }
  loadedSwapPage = result.component;
  swapPagePromise = Promise.resolve(result.component);
}

const loadNetworkDialog = () => import('./components/NetworkDialog').then((module) => module.NetworkDialog);
const loadWalletDialog = () => import('./components/WalletDialog').then((module) => module.WalletDialog);
const loadWalletDetailsDialog = () =>
  import('./components/WalletDetailsDialog').then((module) => module.WalletDetailsDialog);
const loadTradeHistoryDialog = () =>
  import('./components/TradeHistoryDialog').then((module) => module.TradeHistoryDialog);
const loadTxToast = () => import('./components/TxToast').then((module) => module.TxToast);
const loadWalletSessionRuntime = () => import('./runtime/wallet-session-runtime');
const loadRpcSelectionRuntime = () => import('./runtime/rpc-selection-runtime');
const refreshRpcSelection = (chainId: number) => {
  void loadRpcSelectionRuntime()
    .then((runtime) => runtime.refreshAppRpcSelection({ chainId }))
    .catch(() => undefined);
};
const loadTradeHistoryRuntime = () => import('./runtime/trade-history-runtime');
const loadRpcFooterStatusRuntime = () => import('./runtime/rpc-footer-status-runtime');
const loadSiteFooter = () => import('../../shared/components/SiteFooter').then((module) => module.SiteFooter);
const loadAnnouncementControllerHost = () => import('../../shared/announcements/use-announcement-controller')
  .then((module) => module.Host);
const SELECTABLE_CHAINS = getSelectableChains(SUPPORTED_CHAINS);
const EVM_LOCALE_MODULES: LocaleMessageModule[] = ['app', 'evm'];
const EVM_LIQUIDITY_DEFERRED_LOCALE_MODULES: LocaleMessageModule[] = ['liquidity'];
const FULL_RPC_SELECTION_FALLBACK_DELAY_MS = 8_000;
const FULL_RPC_SELECTION_IDLE_TIMEOUT_MS = 2_000;
const FULL_RPC_SELECTION_MIN_DELAY_MS = 2_800;
function featureProfilesForRoute(route: AppRoute, chainId: number): readonly EvmFeatureProfileKey[] {
  if (route.id === 'swap') return swapFeatureProfilesForChain(chainId);
  if (route.id === 'liquidity') return LIQUIDITY_FEATURE_PROFILES;
  return [];
}

interface EvmShellProps {
  initialChainId?: number;
  initialChainSelectionRevision?: number;
  onPreloadNetwork?: (network: SelectableNetwork) => void;
  onSelectNetwork?: (network: SelectableNetwork) => void;
}

function resolveInitialChainId(initialChainId: number | undefined): number {
  const linkedNetwork = swapNetworkFromPath(window.location.pathname);
  if (linkedNetwork?.networkKind === 'evm') return linkedNetwork.chainId;
  if (initialChainId && isSelectableChainId(initialChainId)) {
    return initialChainId;
  }
  return readStoredChainId(SELECTABLE_CHAINS);
}

function localeModulesForRoute(route: AppRoute): LocaleMessageModule[] {
  return route.id === 'liquidity' ? EVM_LIQUIDITY_DEFERRED_LOCALE_MODULES : [];
}

export function EvmShell(props: EvmShellProps) {
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => routeFromLocation(window.location.pathname));
  const [chainId, setChainId] = useState(() => resolveInitialChainId(props.initialChainId));
  const [wallets, setWallets] = useState<WalletTarget[]>([]);
  const [wallet, setWallet] = useState<WalletState>();
  const limitSession = useLimitWalletSession(wallet);
  const [detectedWalletNetwork, setDetectedWalletNetwork] = useState<Pick<WalletState, 'chainId' | 'provider'>>();
  const [walletOpen, setWalletOpen] = useState(false);
  const [connectingWalletId, setConnectingWalletId] = useState<WalletId>();
  const [walletConnectionError, setWalletConnectionError] = useState('');
  const [walletDetailsOpen, setWalletDetailsOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tradeRecords, setTradeRecords] = useState<TradeRecord[]>([]);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [footerNodeStatus, setFooterNodeStatus] = useState<SiteFooterNodeStatus>({});
  const [primaryStaticContentReadyChainId, setPrimaryStaticContentReadyChainId] = useState<number>();
  const [quoteCriticalWindowActive, setQuoteCriticalWindowActive] = useState(false);
  const [pageBlockingModalOpen, setPageBlockingModalOpen] = useState(false);
  const [primaryContentFallbackKey, setPrimaryContentFallbackKey] = useState('');
  const [announcementOpenRequest, setAnnouncementOpenRequest] = useState(0);
  const [featureProfilesReadyKey, setFeatureProfilesReadyKey] = useState(() => {
    const route = routeFromLocation(window.location.pathname);
    const resolvedChainId = resolveInitialChainId(props.initialChainId);
    const keys = featureProfilesForRoute(route, resolvedChainId);
    return keys.length > 0 ? `${route.id}:${resolvedChainId}:${keys.join(',')}` : '';
  });
  const [, setLocaleRevision] = useState(0);
  const promptedMismatchKeyRef = useRef<string>();
  const walletConnectionRequestRef = useRef<Promise<WalletState>>();
  const walletConnectionRevisionRef = useRef(0);
  const walletStateRef = useRef(wallet);
  walletStateRef.current = wallet;
  const pageChainIdRef = useRef(chainId);
  pageChainIdRef.current = chainId;
  const pageChainRevisionRef = useRef(props.initialChainSelectionRevision === undefined ? 0 : 1);
  const linkedChainSelectionRef = useRef(
    props.initialChainSelectionRevision === undefined && swapNetworkFromPath(window.location.pathname)?.networkKind === 'evm',
  );
  const manualChainSelectionRef = useRef(props.initialChainSelectionRevision !== undefined || linkedChainSelectionRef.current);
  const walletChainSyncRequestRef = useRef<Promise<void>>();
  const mismatchDialogAutoOpenedRef = useRef(false);
  const { notifications: txNotifications } = useTxNotifications();
  const NetworkDialog = useLazyComponent(networkOpen, loadNetworkDialog);
  const WalletDialog = useLazyComponent(walletOpen, loadWalletDialog);
  const WalletDetailsDialog = useLazyComponent(walletDetailsOpen, loadWalletDetailsDialog);
  const TradeHistoryDialog = useLazyComponent(historyOpen, loadTradeHistoryDialog);
  const SwapPage = useLazyComponent(activeRoute.id === 'swap', loadSwapPage, loadedSwapPage);
  const LiquidityPage = useLazyComponent(activeRoute.id === 'liquidity', loadLiquidityPage, loadedLiquidityPage);
  const TransactionRecordsPage = useLazyComponent(
    activeRoute.id === 'transactions',
    loadTransactionRecordsPage,
    loadedTransactionRecordsPage,
  );
  const TxToast = useLazyComponent(txNotifications.length > 0, loadTxToast);
  const requiredFeatureProfiles = featureProfilesForRoute(activeRoute, chainId);
  const featureProfileKey = `${activeRoute.id}:${chainId}:${requiredFeatureProfiles.join(',')}`;
  const featureProfilesReady = requiredFeatureProfiles.length === 0 || featureProfilesReadyKey === featureProfileKey;

  const synchronizeToCurrentPageChain = async (
    runtime: Awaited<ReturnType<typeof loadWalletSessionRuntime>>,
    connectedWallet: WalletState,
    isCurrent: () => boolean,
  ): Promise<WalletState | undefined> => {
    let currentWallet = connectedWallet;
    let account: WalletState['account'] | undefined = connectedWallet.account;
    const trackAccount = (...args: unknown[]) => {
      account = Array.isArray(args[0]) ? args[0][0] as WalletState['account'] | undefined : undefined;
    };
    // 首次恢复尚未发布 wallet 状态；先监听等待期间的账户事件，避免漏掉新账户或断开。
    connectedWallet.provider.on?.('accountsChanged', trackAccount);
    try {
      while (isCurrent()) {
        const revision = pageChainRevisionRef.current;
        const targetChainId = pageChainIdRef.current;
        currentWallet = await runtime.synchronizeConnectedWalletChain(currentWallet, targetChainId);
        if (!isCurrent() || !account) return undefined;
        if (revision !== pageChainRevisionRef.current) continue;
        if (currentWallet.chainId === targetChainId) manualChainSelectionRef.current = false;
        return { ...currentWallet, account };
      }
      return undefined;
    } finally {
      connectedWallet.provider.removeListener?.('accountsChanged', trackAccount);
    }
  };

  useEffect(() => {
    if (requiredFeatureProfiles.length === 0) return undefined;
    let active = true;
    void loadEvmChainFeatureProfiles(chainId, requiredFeatureProfiles)
      .then(() => {
        if (active) setFeatureProfilesReadyKey(featureProfileKey);
      })
      .catch(() => {
        if (active) setFeatureProfilesReadyKey('');
      });
    return () => {
      active = false;
    };
  }, [chainId, featureProfileKey]);

  useEffect(() => {
    const linkedNetwork = swapNetworkFromPath(window.location.pathname);
    if (linkedNetwork?.networkKind === 'evm') {
      storeChainId(linkedNetwork.chainId);
    } else if (props.initialChainId && isSelectableChainId(props.initialChainId)) {
      storeChainId(props.initialChainId);
    }
  }, [props.initialChainId]);

  useEffect(() => {
    const syncRoute = () => {
      const nextRoute = routeFromLocation(window.location.pathname);
      setActiveRoute(nextRoute);
      const linkedNetwork = swapNetworkFromPath(window.location.pathname);
      if (linkedNetwork?.networkKind === 'evm' && linkedNetwork.chainId !== pageChainIdRef.current) {
        pageChainRevisionRef.current += 1;
        pageChainIdRef.current = linkedNetwork.chainId;
        linkedChainSelectionRef.current = true;
        manualChainSelectionRef.current = true;
        storeChainId(linkedNetwork.chainId);
        setChainId(linkedNetwork.chainId);
        refreshRpcSelection(linkedNetwork.chainId);
      }
    };
    window.addEventListener('popstate', syncRoute);
    syncRoute();
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  const navigateRoute = (route: AppRoute) => {
    const network = swapNetworkForEvmChain(chainId);
    window.history.pushState(null, '', route.id === 'swap' && network ? swapPathForNetwork(network) : route.path);
    setActiveRoute(route);
  };

  useEffect(() => {
    let active = true;
    const initialLocale = initLocale();
    const connectionRevision = walletConnectionRevisionRef.current;
    const canRestore = () => active && connectionRevision === walletConnectionRevisionRef.current;
    const forgetConnection = () => {
      clearStoredWalletId();
      discardCachedLimitSession();
    };
    setLocaleState(initialLocale);
    const storedWalletId = getStoredWalletId();
    if (storedWalletId) {
      void loadWalletSessionRuntime()
        .then(async (walletRuntime) => {
          let detected = walletRuntime.detectWalletTargets();
          if (!canRestore()) return;
          setWallets(detected);
          let target = detected.find((item) => item.id === storedWalletId);
          if (!target) {
            detected = await walletRuntime.refreshWalletTargets().catch(() => []);
            if (!canRestore()) return;
            setWallets(detected);
            target = detected.find((item) => item.id === storedWalletId);
          }
          if (!target) {
            forgetConnection();
            return;
          }
          let nextWallet = await walletRuntime.readWalletConnection(target.provider, target.id, {
            requestAccounts: 'ifPermissioned',
          });
          if (!canRestore()) return;
          if (!nextWallet) {
            forgetConnection();
            return;
          }
          if (manualChainSelectionRef.current) {
            if (linkedChainSelectionRef.current) {
              setWallet(nextWallet);
              return;
            }
            nextWallet = await synchronizeToCurrentPageChain(walletRuntime, nextWallet, canRestore);
            if (!canRestore() || !nextWallet) return;
            setWallet(nextWallet);
            return;
          }
          setWallet(nextWallet);
          // 钱包已处于可选 EVM 链时采用钱包链，并按链隔离后续状态与 RPC。
          if (isSelectableChainId(nextWallet.chainId)) {
            storeChainId(nextWallet.chainId);
            setChainId(nextWallet.chainId);
            const network = swapNetworkForEvmChain(nextWallet.chainId);
            if (network) replaceSwapNetworkUrl(network);
          }
        })
        .catch(() => {
          if (canRestore()) forgetConnection();
        });
    } else {
      discardCachedLimitSession();
    }
    return () => {
      active = false;
      walletConnectionRevisionRef.current += 1;
    };
  }, []);

  useEffect(() => {
    void loadRpcSelectionRuntime()
      .then((runtime) => runtime.startAppRpcStartupSelection({ chainId }))
      .catch(() => undefined);
  }, [chainId]);

  const markPrimaryStaticContentReady = useCallback(() => {
    setPrimaryStaticContentReadyChainId(chainId);
  }, [chainId]);

  const nonSwapRouteReady = (
    (activeRoute.id === 'liquidity' && Boolean(LiquidityPage))
    || (activeRoute.id === 'transactions' && Boolean(TransactionRecordsPage))
  );
  const primaryContentKey = `${activeRoute.id}:${chainId}`;
  const primaryContentReady = (activeRoute.id === 'swap'
    ? primaryStaticContentReadyChainId === chainId
    : nonSwapRouteReady) || primaryContentFallbackKey === primaryContentKey;
  const blockingModalOpen = pageBlockingModalOpen
    || walletOpen
    || walletDetailsOpen
    || networkOpen
    || historyOpen;
  const announcementIdleReady = useFirstScreenIdleReady(
    primaryContentReady && !quoteCriticalWindowActive,
    ANNOUNCEMENT_IDLE_MIN_DELAY_MS,
  );
  const secondaryContentReady = useFirstScreenIdleReady(
    primaryContentReady && !quoteCriticalWindowActive,
    1_600,
  );
  const SiteFooter = useLazyComponent(secondaryContentReady, loadSiteFooter);
  const AnnouncementControllerHost = useLazyComponent(
    announcementIdleReady || announcementOpenRequest > 0,
    loadAnnouncementControllerHost,
  );

  useEffect(() => {
    if (primaryContentReady) return undefined;
    const timeout = window.setTimeout(() => setPrimaryContentFallbackKey(primaryContentKey), 8_000);
    return () => window.clearTimeout(timeout);
  }, [primaryContentKey, primaryContentReady]);

  useEffect(() => {
    if (quoteCriticalWindowActive) return undefined;
    let cancelled = false;
    let idleHandle: number | undefined;
    let fallbackHandle: number | undefined;
    let delayHandle: number | undefined;
    let taskHandle: number | undefined;
    const startFullSelection = () => {
      if (cancelled) return;
      void loadRpcSelectionRuntime()
        .then((runtime) => runtime.startAppRpcSelection({ chainId }))
        .catch(() => undefined);
    };
    const scheduleFullSelection = () => {
      if (cancelled) return;
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(startFullSelection, { timeout: FULL_RPC_SELECTION_IDLE_TIMEOUT_MS });
        return;
      }
      taskHandle = window.setTimeout(startFullSelection, 0);
    };
    const primaryContentReady = activeRoute.id === 'swap'
      ? primaryStaticContentReadyChainId === chainId
      : nonSwapRouteReady;
    if (primaryContentReady) {
      delayHandle = window.setTimeout(
        scheduleFullSelection,
        FULL_RPC_SELECTION_MIN_DELAY_MS,
      );
    } else {
      fallbackHandle = window.setTimeout(scheduleFullSelection, FULL_RPC_SELECTION_FALLBACK_DELAY_MS);
    }
    return () => {
      cancelled = true;
      if (fallbackHandle !== undefined) window.clearTimeout(fallbackHandle);
      if (delayHandle !== undefined) window.clearTimeout(delayHandle);
      if (taskHandle !== undefined) window.clearTimeout(taskHandle);
      if (idleHandle !== undefined && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle);
      }
    };
  }, [
    activeRoute.id,
    chainId,
    nonSwapRouteReady,
    primaryStaticContentReadyChainId,
    quoteCriticalWindowActive,
  ]);

  useEffect(() => {
    if (!secondaryContentReady) return undefined;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    setFooterNodeStatus({});
    void loadRpcFooterStatusRuntime()
      .then((runtime) => {
        if (!active) return;
        unsubscribe = runtime.subscribeRpcFooterStatus(chainId, setFooterNodeStatus);
      })
      .catch(() => {
        if (active) setFooterNodeStatus({ unavailable: true });
      });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [chainId, secondaryContentReady]);

  useEffect(() => {
    if (locale === 'en-US' || !secondaryContentReady) return undefined;
    let cancelled = false;
    const deferredEvmLocalePromise = import('../../shared/i18n/evm-deferred-locale-loader')
      .then((module) => module.loadEvmDeferredLocaleMessages(locale));
    void Promise.all([
      deferredEvmLocalePromise,
      loadLocaleMessages(locale, localeModulesForRoute(activeRoute)),
    ]).then(() => {
      if (!cancelled) setLocaleRevision((value) => value + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [activeRoute, locale, secondaryContentReady]);

  useEffect(() => {
    if (!wallet?.provider.on) return;
    let active = true;
    const onAccountsChanged = (accounts: unknown) => {
      const nextAccount = Array.isArray(accounts) ? (accounts[0] as `0x${string}` | undefined) : undefined;
      if (walletStateRef.current?.account.toLowerCase() !== nextAccount?.toLowerCase()) {
        walletConnectionRevisionRef.current += 1;
      }
      if (!nextAccount) {
        clearStoredWalletId();
        setWallet(undefined);
        return;
      }
      setWallet((current) => (current ? { ...current, account: nextAccount } : current));
    };
    const onChainChanged = (chainHex: unknown) => {
      if (typeof chainHex !== 'string') return;
      const nextChainId = Number.parseInt(chainHex, 16);
      const selectionRevision = pageChainRevisionRef.current;
      const applyChainChange = (actualChainId: number | undefined) => {
        if (!active || selectionRevision !== pageChainRevisionRef.current || actualChainId !== nextChainId) return;
        setWallet((current) => (current ? { ...current, chainId: actualChainId } : current));
        if (actualChainId === pageChainIdRef.current) manualChainSelectionRef.current = false;
        if (!manualChainSelectionRef.current && isSelectableChainId(actualChainId)) {
          storeChainId(actualChainId);
          pageChainIdRef.current = actualChainId;
          setChainId(actualChainId);
          const network = swapNetworkForEvmChain(actualChainId);
          if (network) replaceSwapNetworkUrl(network);
          refreshRpcSelection(actualChainId);
        }
      };
      if (selectionRevision === 0) applyChainChange(nextChainId);
      else void readWalletChainId(wallet.provider, { refresh: true }).then(applyChainChange);
    };
    wallet.provider.on('accountsChanged', onAccountsChanged);
    wallet.provider.on('chainChanged', onChainChanged);
    return () => {
      active = false;
      wallet.provider.removeListener?.('accountsChanged', onAccountsChanged);
      wallet.provider.removeListener?.('chainChanged', onChainChanged);
    };
  }, [wallet?.provider]);

  useEffect(() => {
    if (!wallet || wallet.chainId === chainId) {
      promptedMismatchKeyRef.current = undefined;
      if (mismatchDialogAutoOpenedRef.current) {
        mismatchDialogAutoOpenedRef.current = false;
        setNetworkOpen(false);
      }
      return;
    }
    const mismatchKey = `${wallet.account.toLowerCase()}:${wallet.chainId}:${chainId}`;
    setDetectedWalletNetwork({ chainId: wallet.chainId, provider: wallet.provider });
    if (linkedChainSelectionRef.current) return;
    if (promptedMismatchKeyRef.current === mismatchKey) return;
    promptedMismatchKeyRef.current = mismatchKey;
    mismatchDialogAutoOpenedRef.current = true;
    setWalletOpen(false);
    setWalletDetailsOpen(false);
    setNetworkOpen(true);
  }, [chainId, wallet]);

  useEffect(() => {
    applyTheme(themeMode);
  }, [themeMode]);

  useEffect(() => {
    if (!wallet) setTradeRecords([]);
  }, [wallet]);

  const changeTheme = (mode: ThemeMode) => {
    storeTheme(mode);
    setThemeMode(mode);
    applyTheme(mode);
  };

  const changeLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    setLocaleState(nextLocale);
    if (nextLocale === 'en-US') {
      setLocaleRevision((value) => value + 1);
      return;
    }
    void loadLocaleMessages(nextLocale, EVM_LOCALE_MODULES).then(() => {
      setLocaleRevision((value) => value + 1);
    });
  };

  const connectWallet = (selected?: WalletTarget): Promise<WalletState> => {
    if (walletConnectionRequestRef.current) return walletConnectionRequestRef.current;
    const connectionRevision = ++walletConnectionRevisionRef.current;
    const isCurrentConnection = () => connectionRevision === walletConnectionRevisionRef.current;
    const assertCurrentConnection = () => {
      if (!isCurrentConnection()) throw new Error('Wallet connection cancelled');
    };
    setConnectingWalletId(selected?.id);
    setWalletConnectionError('');
    const request = (async () => {
      try {
        const walletRuntime = await loadWalletSessionRuntime();
        assertCurrentConnection();
        const detected = selected ? wallets : await walletRuntime.refreshWalletTargets();
        assertCurrentConnection();
        setWallets(detected);
        const target = selected ?? detected[0];
        if (!target) throw new Error(walletRuntime.getWalletLaunchGuidance('injected'));
        if (!selected) setConnectingWalletId(target.id);
        const connectedWallet = await walletRuntime.requestWalletConnection(target.provider, target.id);
        assertCurrentConnection();
        manualChainSelectionRef.current = true;
        const nextWallet = await synchronizeToCurrentPageChain(walletRuntime, connectedWallet, isCurrentConnection);
        assertCurrentConnection();
        if (!nextWallet) throw new Error('Wallet connection cancelled');
        setWallet(nextWallet);
        setWalletOpen(false);
        const persistConnectionHint = () => {
          if (isCurrentConnection()) storeWalletConnectionHint(nextWallet.walletId, pageChainIdRef.current);
        };
        window.setTimeout(persistConnectionHint, 0);
        return nextWallet;
      } catch (error) {
        if (isCurrentConnection()) setWalletConnectionError(t('Wallet connection failed. Try again.'));
        throw error;
      } finally {
        if (isCurrentConnection()) setConnectingWalletId(undefined);
      }
    })();
    walletConnectionRequestRef.current = request;
    const clearRequest = () => {
      if (walletConnectionRequestRef.current === request) walletConnectionRequestRef.current = undefined;
    };
    void request.then(clearRequest, clearRequest);
    return request;
  };

  const openWalletDialog = () => {
    if (wallet) {
      setWalletDetailsOpen(true);
      return;
    }
    setWalletConnectionError('');
    setWalletOpen(true);
    void loadWalletSessionRuntime()
      .then(async (walletRuntime) => {
        setWallets(walletRuntime.detectWalletTargets());
        setWallets(await walletRuntime.refreshWalletTargets());
      })
      .catch(() => undefined);
  };

  const disconnectWallet = () => {
    walletConnectionRevisionRef.current += 1;
    walletConnectionRequestRef.current = undefined;
    clearStoredWalletId();
    setWallet(undefined);
    setWalletDetailsOpen(false);
  };

  const refreshDetectedWalletNetwork = () => {
    if (wallet) {
      setDetectedWalletNetwork({ chainId: wallet.chainId, provider: wallet.provider });
      return;
    }
    void loadWalletSessionRuntime()
      .then(async (walletRuntime) => {
        const detected = wallets.length > 0 ? wallets : walletRuntime.detectWalletTargets();
        if (wallets.length === 0 && detected.length > 0) setWallets(detected);
        const provider = detected[0]?.provider;
        if (!provider) {
          setDetectedWalletNetwork(undefined);
          return;
        }
        const currentChainId = await readWalletChainId(provider);
        setDetectedWalletNetwork(currentChainId ? { chainId: currentChainId, provider } : undefined);
      })
      .catch(() => setDetectedWalletNetwork(undefined));
  };

  const openNetworkDialog = () => {
    mismatchDialogAutoOpenedRef.current = false;
    setNetworkOpen(true);
    refreshDetectedWalletNetwork();
  };

  const reselectNetworkFromWallet = () => {
    setWalletOpen(false);
    openNetworkDialog();
  };

  const changeChain = (nextChainId: number) => {
    if (!isSelectableChainId(nextChainId)) return;
    const selectionRevision = ++pageChainRevisionRef.current;
    linkedChainSelectionRef.current = false;
    manualChainSelectionRef.current = true;
    pageChainIdRef.current = nextChainId;
    storeChainId(nextChainId);
    setChainId(nextChainId);
    const network = swapNetworkForEvmChain(nextChainId);
    if (network) replaceSwapNetworkUrl(network);
    refreshRpcSelection(nextChainId);
    mismatchDialogAutoOpenedRef.current = false;
    setNetworkOpen(false);
    if (!wallet) return;
    const connectionRevision = walletConnectionRevisionRef.current;
    const isCurrentConnection = () => connectionRevision === walletConnectionRevisionRef.current;
    const previousRequest = walletChainSyncRequestRef.current ?? Promise.resolve();
    const request = previousRequest.then(async () => {
      if (!isCurrentConnection() || selectionRevision !== pageChainRevisionRef.current) return;
      const walletRuntime = await loadWalletSessionRuntime();
      if (!isCurrentConnection() || selectionRevision !== pageChainRevisionRef.current) return;
      const actualChainId = await readWalletChainId(wallet.provider, { refresh: true });
      if (!isCurrentConnection() || selectionRevision !== pageChainRevisionRef.current) return;
      const nextWallet = await synchronizeToCurrentPageChain(
        walletRuntime,
        { ...wallet, chainId: actualChainId ?? 0 },
        isCurrentConnection,
      );
      if (nextWallet && isCurrentConnection()) setWallet(nextWallet);
    }).catch(() => {
      // 用户拒绝或钱包不支持切链时不回滚项目链；提交交易前仍会再次要求切换。
    });
    walletChainSyncRequestRef.current = request;
  };

  const changeNetwork = (network: SelectableNetwork) => {
    if (network.networkKind === 'evm') {
      changeChain(network.chainId);
      return;
    }
    setNetworkOpen(false);
    walletConnectionRevisionRef.current += 1;
    props.onSelectNetwork?.(network);
  };

  const recordTrade = (record: TradeRecord) => {
    void loadTradeHistoryRuntime().then((runtime) => {
      setTradeRecords(runtime.saveTradeRecord(record));
    });
  };

  const openHistory = () => {
    setHistoryOpen(true);
    if (!wallet) return;
    void loadTradeHistoryRuntime().then((runtime) => {
      setTradeRecords(runtime.readTradeHistory(chainId, wallet.account));
    });
  };

  const clearCurrentHistory = () => {
    if (!wallet) {
      setTradeRecords([]);
      return;
    }
    void loadTradeHistoryRuntime().then((runtime) => {
      runtime.clearTradeHistory(chainId, wallet.account);
      setTradeRecords([]);
    });
  };

  const renderRoute = () => {
    if (activeRoute.id === 'swap') {
      return SwapPage && featureProfilesReady ? (
        <SwapPage
          chainId={chainId}
          locale={locale}
          wallet={wallet}
          limitSession={limitSession}
          onWalletChange={setWallet}
          connectWallet={connectWallet}
          themeMode={themeMode}
          onThemeChange={changeTheme}
          onTradeRecorded={recordTrade}
          onOpenHistory={openHistory}
          onPrimaryStaticContentReady={markPrimaryStaticContentReady}
          onBlockingModalChange={setPageBlockingModalOpen}
          onQuoteCriticalWindowChange={setQuoteCriticalWindowActive}
        />
      ) : (
        <section class="route-loading">
          <BrandLoader size={80} ariaLabel={t('Loading')} />
        </section>
      );
    }
    if (activeRoute.id === 'liquidity') {
      return LiquidityPage && featureProfilesReady ? (
        <LiquidityPage
          chainId={chainId}
          wallet={wallet}
          themeMode={themeMode}
          onThemeChange={changeTheme}
          onChainActionRecorded={recordTrade}
          onBlockingModalChange={setPageBlockingModalOpen}
        />
      ) : (
        <section class="route-loading">
          <BrandLoader size={80} ariaLabel={t('Loading')} />
        </section>
      );
    }
    if (activeRoute.id === 'transactions') {
      return TransactionRecordsPage ? (
        <TransactionRecordsPage
          chainId={chainId}
          walletAddress={wallet?.account}
          onConnectWallet={openWalletDialog}
        />
      ) : (
        <section class="route-loading">
          <BrandLoader size={80} ariaLabel={t('Loading')} />
        </section>
      );
    }
    return null;
  };

  return (
    <main class="app-shell">
      <AppHeader
        activeRoute={activeRoute}
        chains={SELECTABLE_CHAINS}
        chainId={chainId}
        wallet={wallet}
        wallets={wallets}
        locale={locale}
        themeMode={themeMode}
        onNavigate={navigateRoute}
        onOpenNetwork={openNetworkDialog}
        onConnect={openWalletDialog}
        onLocaleChange={changeLocale}
        onThemeChange={changeTheme}
        announcement={{
          onOpen: () => setAnnouncementOpenRequest(announcementOpenRequest + 1),
        }}
      />
      {renderRoute()}
      <div class="site-footer-slot">
        {SiteFooter ? <SiteFooter nodeStatus={footerNodeStatus} /> : null}
      </div>
      {NetworkDialog ? (
        <NetworkDialog
          open={networkOpen}
          chains={SELECTABLE_CHAINS}
          chainId={chainId}
          walletNetwork={wallet ?? detectedWalletNetwork}
          onPreload={props.onPreloadNetwork}
          onClose={() => {
            mismatchDialogAutoOpenedRef.current = false;
            setNetworkOpen(false);
          }}
          onSelect={changeNetwork}
        />
      ) : null}
      {WalletDialog ? (
        <WalletDialog
          open={walletOpen}
          wallets={wallets}
          connectingWalletId={connectingWalletId}
          error={walletConnectionError}
          onClose={() => setWalletOpen(false)}
          onReselectNetwork={reselectNetworkFromWallet}
          onSelect={(target) => void connectWallet(target).catch(() => undefined)}
        />
      ) : null}
      {WalletDetailsDialog ? (
        <WalletDetailsDialog
          open={walletDetailsOpen}
          wallet={wallet}
          onClose={() => setWalletDetailsOpen(false)}
          onDisconnect={disconnectWallet}
        />
      ) : null}
      {TradeHistoryDialog ? (
        <TradeHistoryDialog
          open={historyOpen}
          records={tradeRecords}
          onClose={() => setHistoryOpen(false)}
          onClear={clearCurrentHistory}
        />
      ) : null}
      {TxToast ? <TxToast /> : null}
      {AnnouncementControllerHost ? (
        <AnnouncementControllerHost
          locale={locale}
          idle={announcementIdleReady}
          blocked={blockingModalOpen}
          request={announcementOpenRequest}
        />
      ) : null}
    </main>
  );
}
