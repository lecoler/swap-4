import type { Connection } from '@solana/web3.js';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { NAV_ROUTES, type AppRoute } from '../../app/routes';
import { routeFromLocation } from '../../app/router';
import { getSelectableNetworks, SOLANA_CHAIN_ICON_SRC, type SelectableNetwork } from '../../config/networks';
import { t, type Locale, getStoredLocale, setLocale } from '../../shared/i18n';
import { loadLocaleMessages, requestLocaleLoadIdleCallback } from '../../shared/i18n/locale-loader';
import { applyTheme, getStoredTheme, storeTheme, type ThemeMode } from '../../shared/theme/theme';
import { AppHeaderView } from '../../shared/components/AppHeaderView';
import type { WalletOptionView } from '../../shared/components/WalletDialogView';
import { useLazyComponent } from '../../shared/hooks/useLazyComponent';
import { useFirstScreenIdleReady } from '../../shared/hooks/use-first-screen-idle-ready';
import { ANNOUNCEMENT_IDLE_MIN_DELAY_MS } from '../../shared/scheduler/idle-timing';
import type { TxNotificationView, TradeHistoryRecordView } from '../../shared/tx/types';
import { formatSolanaUnits } from './domains/amount';
import {
  connectSolanaWallet,
  detectSolanaProviders,
  disconnectSolanaWallet,
  restoreSolanaWallet,
  type ConnectedSolanaWallet,
  type SolanaWalletProviderInfo,
} from './domains/wallet';
import { clearStoredSolanaWalletId, getStoredSolanaWalletId, storeSolanaWalletId } from './domains/wallet-persistence';
import type { SolanaTrade } from './domains/types';
import type { SolanaHistoryType, SolanaTradeRecord } from './domains/trade-history';
import {
  SOLANA_CHAIN_ID,
  SOLANA_EXPLORER_ICON_SRC,
  SOLANA_EXPLORER_URL,
  SOLANA_RPC_URL,
} from './domains/config';
import { loadSolanaSdkModule } from './domains/sdk-runtime';
import { SolanaSwapPage } from './pages/SolanaSwapPage';
import './solana.css';

interface SolanaShellProps {
  routeLoading?: ComponentChildren;
  onPreloadNetwork?: (network: SelectableNetwork) => void;
  onSelectNetwork?: (network: SelectableNetwork) => void;
}

const SOLANA_NAV_ROUTES = NAV_ROUTES.filter((route) => route.id === 'swap' || route.id === 'transactions');
const SOLANA_LOCALE_MODULES = ['app', 'solana'] as const;
const loadNetworkSelectionDialog = () =>
  import('../../shared/components/NetworkSelectionDialog').then((module) => module.NetworkSelectionDialog);
const loadWalletDialogView = () => import('../../shared/components/WalletDialogView').then((module) => module.WalletDialogView);
const loadWalletDetailsDialogView = () =>
  import('../../shared/components/WalletDetailsDialogView').then((module) => module.WalletDetailsDialogView);
const loadTradeHistoryDialogView = () =>
  import('../../shared/components/TradeHistoryDialogView').then((module) => module.TradeHistoryDialogView);
const loadTxToastView = () => import('../../shared/components/TxToastView').then((module) => module.TxToastView);
const loadTransactionRecordsPage = () =>
  import('../../shared/pages/TransactionRecordsPage').then((module) => module.TransactionRecordsPage);
const loadSiteFooter = () => import('../../shared/components/SiteFooter').then((module) => module.SiteFooter);
const loadAnnouncementControllerHost = () => import('../../shared/announcements/use-announcement-controller')
  .then((module) => module.Host);
let solanaConnectionPromise: Promise<Connection> | undefined;
let solanaTradeHistoryRuntimePromise: Promise<typeof import('./domains/trade-history')> | undefined;

function loadSolanaConnection(): Promise<Connection> {
  solanaConnectionPromise ??= loadSolanaSdkModule(() => import('./domains/client'))
    .then((module) => module.createSolanaConnection())
    .catch((error) => {
      solanaConnectionPromise = undefined;
      throw error;
    });
  return solanaConnectionPromise;
}

function loadSolanaTradeHistoryRuntime(): Promise<typeof import('./domains/trade-history')> {
  solanaTradeHistoryRuntimePromise ??= import('./domains/trade-history').catch((error) => {
    solanaTradeHistoryRuntimePromise = undefined;
    throw error;
  });
  return solanaTradeHistoryRuntimePromise;
}

function solanaExplorerTxUrl(signature: string): string {
  return `${SOLANA_EXPLORER_URL}/tx/${signature}`;
}

function solanaRouteFromLocation(pathname: string): AppRoute {
  const route = routeFromLocation(pathname);
  return SOLANA_NAV_ROUTES.find((item) => item.id === route.id) ?? SOLANA_NAV_ROUTES[0]!;
}

const SOLANA_WALLET_CATALOG: Array<Pick<SolanaWalletProviderInfo, 'id' | 'label'> & { descriptionKey: string; iconSrc: string }> = [
  {
    id: 'phantom',
    label: 'Phantom',
    iconSrc: '/assets/wallets/solana/phantom.svg',
    descriptionKey: 'Phantom Solana wallet provider',
  },
  {
    id: 'backpack',
    label: 'Backpack',
    iconSrc: '/assets/wallets/solana/backpack.png',
    descriptionKey: 'Backpack multichain wallet',
  },
  {
    id: 'solflare',
    label: 'Solflare',
    iconSrc: '/assets/wallets/solana/solflare.svg',
    descriptionKey: 'Solflare Solana wallet',
  },
  {
    id: 'tokenpocket',
    label: 'TokenPocket',
    iconSrc: '/assets/wallets/solana/tokenpocket.svg',
    descriptionKey: 'TokenPocket Solana wallet',
  },
  {
    id: 'trust',
    label: 'Trust Wallet',
    iconSrc: '/assets/wallets/solana/trust.svg',
    descriptionKey: 'Trust Wallet Solana connection',
  },
  {
    id: 'coinbase',
    label: 'Coinbase Wallet',
    iconSrc: '/assets/wallets/solana/coinbase.svg',
    descriptionKey: 'Coinbase Wallet Standard provider',
  },
  {
    id: 'bitget',
    label: 'Bitget',
    iconSrc: '/assets/wallets/solana/bitget.svg',
    descriptionKey: 'Bitget Wallet Solana provider',
  },
  {
    id: 'injected',
    label: 'Solana Wallet',
    iconSrc: '/assets/wallets/injected.svg',
    descriptionKey: 'Generic Solana injected provider',
  },
];

function compactSolanaAddress(address: string): string {
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

function solanaWalletCatalogOption(
  item: Pick<SolanaWalletProviderInfo, 'id' | 'label'> & { descriptionKey: string; iconSrc: string },
  provider?: SolanaWalletProviderInfo,
): WalletOptionView {
  return {
    id: item.id,
    label: provider?.label ?? item.label,
    iconSrc: item.iconSrc,
    detected: Boolean(provider),
    description: t(item.descriptionKey),
  };
}

function buildSolanaWalletOptions(providers: SolanaWalletProviderInfo[]): WalletOptionView[] {
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  return SOLANA_WALLET_CATALOG.map((wallet) => solanaWalletCatalogOption(wallet, providerById.get(wallet.id)));
}

function solanaWalletIconSrc(id: SolanaWalletProviderInfo['id']): string {
  return SOLANA_WALLET_CATALOG.find((wallet) => wallet.id === id)?.iconSrc ?? '/assets/wallets/injected.svg';
}

export function SolanaShell(props: SolanaShellProps) {
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => solanaRouteFromLocation(window.location.pathname));
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [, setLocaleRevision] = useState(0);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [networkOpen, setNetworkOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletDetailsOpen, setWalletDetailsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [wallet, setWallet] = useState<ConnectedSolanaWallet>();
  const [providers, setProviders] = useState<SolanaWalletProviderInfo[]>(() => detectSolanaProviders());
  const [txNotifications, setTxNotifications] = useState<TxNotificationView[]>([]);
  const [tradeRecords, setTradeRecords] = useState<SolanaTradeRecord[]>([]);
  const [primaryStaticContentReady, setPrimaryStaticContentReady] = useState(false);
  const [pageBlockingModalOpen, setPageBlockingModalOpen] = useState(false);
  const [announcementOpenRequest, setAnnouncementOpenRequest] = useState(0);
  const manualDisconnectRef = useRef(false);
  const NetworkSelectionDialog = useLazyComponent(networkOpen, loadNetworkSelectionDialog);
  const WalletDialogView = useLazyComponent(walletOpen, loadWalletDialogView);
  const WalletDetailsDialogView = useLazyComponent(walletDetailsOpen, loadWalletDetailsDialogView);
  const TradeHistoryDialogView = useLazyComponent(historyOpen, loadTradeHistoryDialogView);
  const TxToastView = useLazyComponent(txNotifications.length > 0, loadTxToastView);
  const TransactionRecordsPage = useLazyComponent(activeRoute.id === 'transactions', loadTransactionRecordsPage);
  const SiteFooter = useLazyComponent(true, loadSiteFooter);
  const primaryContentReady = activeRoute.id === 'swap'
    ? primaryStaticContentReady
    : Boolean(TransactionRecordsPage);
  const blockingModalOpen = pageBlockingModalOpen
    || networkOpen
    || walletOpen
    || walletDetailsOpen
    || historyOpen;
  const announcementIdleReady = useFirstScreenIdleReady(
    primaryContentReady,
    ANNOUNCEMENT_IDLE_MIN_DELAY_MS,
  );
  const AnnouncementControllerHost = useLazyComponent(
    announcementIdleReady || announcementOpenRequest > 0,
    loadAnnouncementControllerHost,
  );

  useEffect(() => {
    applyTheme(themeMode);
  }, [themeMode]);

  useEffect(() => {
    const syncRoute = () => setActiveRoute(solanaRouteFromLocation(window.location.pathname));
    window.addEventListener('popstate', syncRoute);
    syncRoute();
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  const navigateRoute = (route: AppRoute) => {
    window.history.pushState(null, '', route.path);
    setActiveRoute(route);
  };

  useEffect(() => {
    if (locale === 'en-US') return undefined;
    let cancelled = false;
    const cancelIdleLoad = requestLocaleLoadIdleCallback(() => {
      void loadLocaleMessages(locale, SOLANA_LOCALE_MODULES).then(() => {
        if (!cancelled) setLocaleRevision((value) => value + 1);
      });
    });
    return () => {
      cancelled = true;
      cancelIdleLoad();
    };
  }, [locale]);

  const refreshProviders = () => {
    const nextProviders = detectSolanaProviders();
    setProviders(nextProviders);
    return nextProviders;
  };

  const openWallet = () => {
    if (wallet) {
      setWalletDetailsOpen(true);
      return;
    }
    refreshProviders();
    setWalletOpen(true);
  };

  const selectWallet = async (option: WalletOptionView) => {
    const provider = providers.find((item) => item.id === option.id);
    if (!provider) return;
    manualDisconnectRef.current = false;
    const [nextWallet] = await Promise.all([connectSolanaWallet(provider), loadSolanaConnection()]);
    storeSolanaWalletId(provider.id);
    setWallet(nextWallet);
    setWalletOpen(false);
  };

  const disconnect = () => {
    manualDisconnectRef.current = true;
    clearStoredSolanaWalletId();
    if (wallet) void disconnectSolanaWallet(wallet.provider);
    setWallet(undefined);
    setWalletDetailsOpen(false);
    setTradeRecords([]);
  };

  const changeLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    setLocaleState(nextLocale);
    if (nextLocale === 'en-US') {
      setLocaleRevision((value) => value + 1);
      return;
    }
    void loadLocaleMessages(nextLocale, SOLANA_LOCALE_MODULES).then(() => {
      setLocaleRevision((value) => value + 1);
    });
  };

  const selectNetwork = (network: SelectableNetwork) => {
    setNetworkOpen(false);
    props.onSelectNetwork?.(network);
  };

  const changeTheme = (mode: ThemeMode) => {
    storeTheme(mode);
    setThemeMode(mode);
    applyTheme(mode);
  };

  const dismissNotification = (id: string) => {
    setTxNotifications((items) => items.filter((item) => item.id !== id));
  };

  const toRecordView = (record: SolanaTradeRecord): TradeHistoryRecordView => ({
    id: record.id,
    status: record.status,
    createdAt: record.createdAt,
    title: record.type === 'wrap' ? 'Wrap SOL' : record.type === 'unwrap' ? 'Unwrap SOL' : t('Swap'),
    tokenInSymbol: record.tokenInSymbol,
    tokenOutSymbol: record.tokenOutSymbol,
    amountIn: record.amountIn,
    amountOut: record.amountOut,
    routeLabel: record.routeLabel,
    chainLabel: 'Solana',
    chainIconSrc: SOLANA_CHAIN_ICON_SRC,
    txId: record.signature,
    explorerUrl: record.signature ? solanaExplorerTxUrl(record.signature) : undefined,
    explorerIconSrc: SOLANA_EXPLORER_ICON_SRC,
  });

  const recordTransaction = (input: {
    status: 'submitting' | 'submitted' | 'success' | 'failed';
    title: string;
    description?: string;
    signature?: string;
    trade?: SolanaTrade;
    type: SolanaHistoryType;
  }) => {
    const notificationId = `${Date.now()}-${input.status}`;
    setTxNotifications((items) => [
      {
        id: notificationId,
        status: input.status,
        title: input.title,
        chainLabel: 'Solana',
        chainIconSrc: SOLANA_CHAIN_ICON_SRC,
        txId: input.signature,
        explorerUrl: input.signature ? solanaExplorerTxUrl(input.signature) : undefined,
        explorerIconSrc: SOLANA_EXPLORER_ICON_SRC,
      },
      ...items,
    ].slice(0, 4));

    if (!wallet || !input.signature || (input.status !== 'success' && input.status !== 'failed')) return;
    const now = Date.now();
    const record: SolanaTradeRecord = {
      id: input.signature,
      wallet: wallet.address,
      type: input.type,
      status: input.status,
      createdAt: now,
      updatedAt: now,
      tokenInSymbol: input.trade?.inputToken.symbol,
      tokenOutSymbol: input.trade?.outputToken.symbol,
      amountIn: input.trade ? formatSolanaUnits(BigInt(input.trade.inputAmount), input.trade.inputToken.decimals) : undefined,
      amountOut: input.trade ? formatSolanaUnits(BigInt(input.trade.outputAmount), input.trade.outputToken.decimals) : undefined,
      routeLabel: input.trade?.routePlan?.map((step) => step.swapInfo?.label).filter(Boolean).join(' -> '),
      signature: input.signature,
    };
    void loadSolanaTradeHistoryRuntime()
      .then((runtime) => runtime.writeSolanaTradeRecord(record))
      .then(setTradeRecords)
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!wallet) {
      setTradeRecords([]);
      return undefined;
    }
    let active = true;
    void loadSolanaTradeHistoryRuntime()
      .then((runtime) => runtime.readSolanaTradeHistory(wallet.address))
      .then((records) => {
        if (active) setTradeRecords(records);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [wallet]);

  useEffect(() => {
    let active = true;
    const detected = detectSolanaProviders();
    setProviders(detected);
    const storedWalletId = getStoredSolanaWalletId();
    const provider = storedWalletId ? detected.find((item) => item.id === storedWalletId) : undefined;
    if (!provider) {
      if (storedWalletId) clearStoredSolanaWalletId();
      return () => {
        active = false;
      };
    }
    void Promise.all([restoreSolanaWallet(provider), loadSolanaConnection()])
      .then(([restored]) => {
        if (!active) return;
        if (restored) {
          setWallet(restored);
        } else {
          clearStoredSolanaWalletId();
        }
      })
      .catch(() => {
        if (active) clearStoredSolanaWalletId();
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!wallet?.provider.on) return;
    const onConnect = (publicKey?: unknown) => {
      if (manualDisconnectRef.current) return;
      const address = publicKey && typeof publicKey === 'object' && 'toBase58' in publicKey ? publicKey : wallet.provider.publicKey;
      if (!address) return;
      void restoreSolanaWallet({
        id: wallet.walletId,
        label: wallet.providerLabel,
        source: 'event',
        provider: wallet.provider,
        priority: 100,
      }).then((restored) => {
        if (restored) setWallet(restored);
      });
    };
    const onDisconnect = () => {
      clearStoredSolanaWalletId();
      setWallet(undefined);
      setTradeRecords([]);
    };
    const onAccountChanged = () => {
      if (manualDisconnectRef.current) return;
      void restoreSolanaWallet({
        id: wallet.walletId,
        label: wallet.providerLabel,
        source: 'event',
        provider: wallet.provider,
        priority: 100,
      }).then((restored) => {
        if (restored) setWallet(restored);
      });
    };
    wallet.provider.on('connect', onConnect);
    wallet.provider.on('disconnect', onDisconnect);
    wallet.provider.on('accountChanged', onAccountChanged);
    return () => {
      const removeProviderListener = wallet.provider.removeListener ?? wallet.provider.off;
      removeProviderListener?.('connect', onConnect);
      removeProviderListener?.('disconnect', onDisconnect);
      removeProviderListener?.('accountChanged', onAccountChanged);
    };
  }, [wallet]);

  const walletLabel = wallet ? compactSolanaAddress(wallet.address) : t('Connect Wallet');
  const walletIconSrc = wallet ? solanaWalletIconSrc(wallet.walletId) : undefined;

  return (
    <main class="app-shell solana-shell" data-connection-endpoint={SOLANA_RPC_URL}>
      <AppHeaderView
        activeRoute={activeRoute}
        navRoutes={SOLANA_NAV_ROUTES}
        network={{ label: 'Solana', iconSrc: SOLANA_CHAIN_ICON_SRC }}
        wallet={{
          label: walletLabel,
          mobileLabel: wallet ? `...${wallet.address.slice(-4)}` : undefined,
          iconSrc: walletIconSrc,
          connected: Boolean(wallet),
        }}
        locale={locale}
        themeMode={themeMode}
        onNavigate={navigateRoute}
        onOpenNetwork={() => setNetworkOpen(true)}
        onConnect={openWallet}
        onLocaleChange={changeLocale}
        onThemeChange={changeTheme}
        announcement={{
          onOpen: () => setAnnouncementOpenRequest(announcementOpenRequest + 1),
        }}
      />
      {activeRoute.id === 'transactions' ? (
        TransactionRecordsPage ? (
          <TransactionRecordsPage
            chainId={SOLANA_CHAIN_ID}
            walletAddress={wallet?.address}
            onConnectWallet={openWallet}
          />
        ) : (
          <section class="route-loading">
            {props.routeLoading}
          </section>
        )
      ) : (
        <SolanaSwapPage
          locale={locale}
          walletAddress={wallet?.address}
          provider={wallet?.provider}
          getConnection={loadSolanaConnection}
          themeMode={themeMode}
          onThemeChange={changeTheme}
          onConnectWallet={openWallet}
          onOpenHistory={() => setHistoryOpen(true)}
          onTransaction={recordTransaction}
          onPrimaryStaticContentReady={() => setPrimaryStaticContentReady(true)}
          onBlockingModalChange={setPageBlockingModalOpen}
        />
      )}
      {SiteFooter ? <SiteFooter /> : null}
      {NetworkSelectionDialog ? (
        <NetworkSelectionDialog
          open={networkOpen}
          networks={getSelectableNetworks()}
          selectedKey="solana"
          selectedLabel={t('Current')}
          onPreload={props.onPreloadNetwork}
          onClose={() => setNetworkOpen(false)}
          onSelect={selectNetwork}
        />
      ) : null}
      {WalletDialogView ? (
        <WalletDialogView
          open={walletOpen}
          options={buildSolanaWalletOptions(providers)}
          note={t('Make sure you are using a trusted wallet environment.')}
          onClose={() => setWalletOpen(false)}
          onReselectNetwork={() => {
            setWalletOpen(false);
            setNetworkOpen(true);
          }}
          onSelect={(option) => void selectWallet(option)}
        />
      ) : null}
      {WalletDetailsDialogView && wallet ? (
        <WalletDetailsDialogView
          open={walletDetailsOpen}
          wallet={{
            walletLabel: wallet.providerLabel,
            walletIconSrc,
            address: wallet.address,
            compactAddress: compactSolanaAddress(wallet.address),
            networkLabel: 'Solana',
            networkIconSrc: SOLANA_CHAIN_ICON_SRC,
          }}
          onClose={() => setWalletDetailsOpen(false)}
          onDisconnect={disconnect}
        />
      ) : null}
      {TradeHistoryDialogView ? (
        <TradeHistoryDialogView
          open={historyOpen}
          records={tradeRecords.map(toRecordView)}
          onClose={() => setHistoryOpen(false)}
          onClear={() => {
            if (!wallet) return;
            setTradeRecords([]);
            void loadSolanaTradeHistoryRuntime()
              .then((runtime) => runtime.clearSolanaTradeHistory(wallet.address))
              .catch(() => undefined);
          }}
        />
      ) : null}
      {TxToastView ? <TxToastView notifications={txNotifications} onDismiss={dismissNotification} /> : null}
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
