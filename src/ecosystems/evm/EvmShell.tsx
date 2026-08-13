import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { readStoredChainId, storeChainId } from './chain-persistence';
import { getSelectableChains, isSelectableChainId, SUPPORTED_CHAINS } from './config/chains';
import { routeFromLocation } from '../../app/router';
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

const importSwapPage = () => import('./pages/swap/SwapPage').then((module) => module.SwapPage);
type SwapPageComponent = Awaited<ReturnType<typeof importSwapPage>>;
type LiquidityPageComponent = typeof import('./pages/liquidity/LiquidityPage').LiquidityPage;
type TransactionRecordsPageComponent = typeof import('../../shared/pages/TransactionRecordsPage').TransactionRecordsPage;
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
  liquidityPagePromise ??= import('./pages/liquidity/LiquidityPage')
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
  transactionRecordsPagePromise ??= import('../../shared/pages/TransactionRecordsPage')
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
const SWAP_FEATURE_PROFILES = ['tokens', 'gas', 'routeFi', 'handlerProfile'] as const satisfies readonly EvmFeatureProfileKey[];
const LIQUIDITY_FEATURE_PROFILES = ['tokens', 'gas', 'liquidity'] as const satisfies readonly EvmFeatureProfileKey[];

function featureProfilesForRoute(route: AppRoute): readonly EvmFeatureProfileKey[] {
  if (route.id === 'swap') return SWAP_FEATURE_PROFILES;
  if (route.id === 'liquidity') return LIQUIDITY_FEATURE_PROFILES;
  return [];
}

export async function preloadInitialEvmRoute(
  pathname: string,
  initialChainId?: number,
  preloadFeatureProfiles = true,
): Promise<void> {
  const route = routeFromLocation(pathname);
  const requiredFeatureProfiles = featureProfilesForRoute(route);
  const featureProfilesPromise = preloadFeatureProfiles && requiredFeatureProfiles.length > 0
    ? loadEvmChainFeatureProfiles(resolveInitialChainId(initialChainId), requiredFeatureProfiles)
    : Promise.resolve();
  if (route.id === 'liquidity') {
    await Promise.all([loadLiquidityPage(), featureProfilesPromise]);
    return;
  }
  if (route.id === 'transactions') {
    await Promise.all([loadTransactionRecordsPage(), featureProfilesPromise]);
    return;
  }
  await Promise.all([loadSwapPage(), featureProfilesPromise]);
}

if (typeof window !== 'undefined' && routeFromLocation(window.location.pathname).id === 'swap') {
  void loadSwapPage();
  if (import.meta.env.MODE !== 'test') {
    void loadEvmChainFeatureProfiles(
      resolveInitialChainId(undefined),
      SWAP_FEATURE_PROFILES,
    ).catch(() => undefined);
  }
}

interface EvmShellProps {
  initialChainId?: number;
  onPreloadNetwork?: (network: SelectableNetwork) => void;
  onSelectNetwork?: (network: SelectableNetwork) => void;
}

function resolveInitialChainId(initialChainId: number | undefined): number {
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
    const keys = featureProfilesForRoute(route);
    return keys.length > 0 ? `${route.id}:${resolvedChainId}:${keys.join(',')}` : '';
  });
  const [, setLocaleRevision] = useState(0);
  const promptedMismatchKeyRef = useRef<string>();
  const walletConnectionRequestRef = useRef<Promise<WalletState>>();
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
  const requiredFeatureProfiles = featureProfilesForRoute(activeRoute);
  const featureProfileKey = `${activeRoute.id}:${chainId}:${requiredFeatureProfiles.join(',')}`;
  const featureProfilesReady = requiredFeatureProfiles.length === 0 || featureProfilesReadyKey === featureProfileKey;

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
    if (props.initialChainId && isSelectableChainId(props.initialChainId)) {
      storeChainId(props.initialChainId);
    }
  }, [props.initialChainId]);

  useEffect(() => {
    const syncRoute = () => {
      const nextRoute = routeFromLocation(window.location.pathname);
      setActiveRoute(nextRoute);
    };
    window.addEventListener('popstate', syncRoute);
    syncRoute();
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  const navigateRoute = (route: AppRoute) => {
    window.history.pushState(null, '', route.path);
    setActiveRoute(route);
  };

  useEffect(() => {
    let active = true;
    const initialLocale = initLocale();
    setLocaleState(initialLocale);
    const storedWalletId = getStoredWalletId();
    if (storedWalletId) {
      void loadWalletSessionRuntime()
        .then(async (walletRuntime) => {
          let detected = walletRuntime.detectWalletTargets();
          if (!active) return;
          setWallets(detected);
          let target = detected.find((item) => item.id === storedWalletId);
          if (!target) {
            detected = await walletRuntime.refreshWalletTargets().catch(() => []);
            if (!active) return;
            setWallets(detected);
            target = detected.find((item) => item.id === storedWalletId);
          }
          if (!target) {
            clearStoredWalletId();
            return;
          }
          const nextWallet = await walletRuntime.readWalletConnection(target.provider, target.id, {
            requestAccounts: 'ifPermissioned',
          });
          if (!active) return;
          if (!nextWallet) {
            clearStoredWalletId();
            return;
          }
          setWallet(nextWallet);
          // 钱包已处于可选 EVM 链时采用钱包链，并按链隔离后续状态与 RPC。
          if (isSelectableChainId(nextWallet.chainId)) {
            storeChainId(nextWallet.chainId);
            setChainId(nextWallet.chainId);
          }
        })
        .catch(() => clearStoredWalletId());
    }
    return () => {
      active = false;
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
    const onAccountsChanged = (accounts: unknown) => {
      const nextAccount = Array.isArray(accounts) ? (accounts[0] as `0x${string}` | undefined) : undefined;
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
      setWallet((current) => (current ? { ...current, chainId: nextChainId } : current));
      if (isSelectableChainId(nextChainId)) {
        storeChainId(nextChainId);
        setChainId(nextChainId);
        refreshRpcSelection(nextChainId);
      }
    };
    wallet.provider.on('accountsChanged', onAccountsChanged);
    wallet.provider.on('chainChanged', onChainChanged);
    return () => {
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
    setConnectingWalletId(selected?.id);
    setWalletConnectionError('');
    const request = (async () => {
      try {
        const walletRuntime = await loadWalletSessionRuntime();
        const detected = selected ? wallets : await walletRuntime.refreshWalletTargets();
        setWallets(detected);
        const target = selected ?? detected[0];
        if (!target) throw new Error(walletRuntime.getWalletLaunchGuidance('injected'));
        if (!selected) setConnectingWalletId(target.id);
        const nextWallet = await walletRuntime.requestWalletConnection(target.provider, target.id);
        setWallet(nextWallet);
        const nextChainId = isSelectableChainId(nextWallet.chainId) ? nextWallet.chainId : undefined;
        if (nextChainId !== undefined) setChainId(nextChainId);
        setWalletOpen(false);
        const persistConnectionHint = () => {
          storeWalletConnectionHint(nextWallet.walletId, nextChainId);
        };
        window.setTimeout(persistConnectionHint, 0);
        return nextWallet;
      } catch (error) {
        setWalletConnectionError(t('Wallet connection failed. Try again.'));
        throw error;
      } finally {
        setConnectingWalletId(undefined);
        walletConnectionRequestRef.current = undefined;
      }
    })();
    walletConnectionRequestRef.current = request;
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
    storeChainId(nextChainId);
    setChainId(nextChainId);
    refreshRpcSelection(nextChainId);
    mismatchDialogAutoOpenedRef.current = false;
    setNetworkOpen(false);
    if (!wallet || wallet.chainId === nextChainId) return;
    void loadWalletSessionRuntime()
      .then((walletRuntime) => walletRuntime.switchWalletChain(wallet.provider, nextChainId))
      .then(() => setWallet((current) => (current ? { ...current, chainId: nextChainId } : current)))
      .catch(() => {
        // 用户拒绝或钱包不支持切链时不回滚项目链；提交交易前仍会再次要求切换。
      });
  };

  const changeNetwork = (network: SelectableNetwork) => {
    if (network.networkKind === 'evm') {
      changeChain(network.chainId);
      return;
    }
    setNetworkOpen(false);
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
