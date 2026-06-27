import { useEffect, useState } from 'preact/hooks';
import { readStoredChainId, storeChainId } from '../chain-persistence';
import { getSelectableChains, isSelectableChainId, SUPPORTED_CHAINS } from '../../config/chains';
import { routeFromLocation } from '../router';
import type { AppRoute } from '../routes';
import {
  clearTradeHistory,
  readTradeHistory,
  saveTradeRecord,
  type TradeRecord,
} from '../../domains/history/trade-history';
import { getStoredLocale, initLocale, setLocale, t, type Locale } from '../../shared/i18n';
import { loadLocaleMessages, requestLocaleLoadIdleCallback } from '../../shared/i18n/locale-loader';
import { applyTheme, getStoredTheme, storeTheme, type ThemeMode } from '../../shared/theme/theme';
import { detectWalletProviders } from '../../domains/wallet/providers';
import { requestEip6963Providers } from '../../domains/wallet/eip6963';
import { readWalletConnection, requestWalletConnection, switchWalletChain } from '../../domains/wallet/eip1193';
import { getWalletLaunchGuidance } from '../../domains/wallet/wallet-launch';
import { clearStoredWalletId, getStoredWalletId, storeWalletId } from '../../domains/wallet/wallet-persistence';
import type { WalletState, WalletTarget } from '../../domains/wallet/wallet-types';
import { SwapPage } from '../../pages/swap/SwapPage';
import { startRpcSelection } from '../../domains/rpc/rpc-selector';
import { requestDelayedRefreshIdleCallback } from '../../shared/scheduler/global-refresh-scheduler';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../../shared/scheduler/idle-timing';
import { useLazyComponent } from '../../hooks/useLazyComponent';
import { useTxNotifications } from '../../domains/tx/use-tx-notifications';
import { AppHeader } from './AppHeader';

const loadLiquidityPage = () => import('../../features/liquidity/page/LiquidityPage').then((module) => module.LiquidityPage);
const loadNetworkDialog = () => import('../../components/NetworkDialog').then((module) => module.NetworkDialog);
const loadWalletDialog = () => import('../../components/WalletDialog').then((module) => module.WalletDialog);
const loadWalletDetailsDialog = () =>
  import('../../components/WalletDetailsDialog').then((module) => module.WalletDetailsDialog);
const loadTradeHistoryDialog = () =>
  import('../../components/TradeHistoryDialog').then((module) => module.TradeHistoryDialog);
const loadTxToast = () => import('../../components/TxToast').then((module) => module.TxToast);
const SELECTABLE_CHAINS = getSelectableChains(SUPPORTED_CHAINS);

export function AppShell() {
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => routeFromLocation(window.location.pathname));
  const [chainId, setChainId] = useState(() => readStoredChainId(SELECTABLE_CHAINS));
  const [wallets, setWallets] = useState<WalletTarget[]>([]);
  const [wallet, setWallet] = useState<WalletState>();
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletDetailsOpen, setWalletDetailsOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tradeRecords, setTradeRecords] = useState<TradeRecord[]>([]);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [, setLocaleRevision] = useState(0);
  const { notifications: txNotifications } = useTxNotifications();
  const NetworkDialog = useLazyComponent(networkOpen, loadNetworkDialog);
  const WalletDialog = useLazyComponent(walletOpen, loadWalletDialog);
  const WalletDetailsDialog = useLazyComponent(walletDetailsOpen, loadWalletDetailsDialog);
  const TradeHistoryDialog = useLazyComponent(historyOpen, loadTradeHistoryDialog);
  const LiquidityPage = useLazyComponent(activeRoute.id === 'liquidity', loadLiquidityPage);
  const TxToast = useLazyComponent(txNotifications.length > 0, loadTxToast);

  const refreshWalletProviders = async (): Promise<WalletTarget[]> => {
    const eip6963Providers = await requestEip6963Providers().catch(() => []);
    const detected = detectWalletProviders(window, eip6963Providers);
    setWallets(detected);
    return detected;
  };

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
    const detected = detectWalletProviders();
    setWallets(detected);
    void requestEip6963Providers().then((eip6963Providers) => {
      if (active) setWallets(detectWalletProviders(window, eip6963Providers));
    }).catch(() => undefined);
    const initialLocale = initLocale();
    setLocaleState(initialLocale);
    const storedWalletId = getStoredWalletId();
    const target = detected.find((item) => item.id === storedWalletId);
    const runRpcSelection = () => {
      void startRpcSelection({ chainId }).catch(() => undefined);
    };
    const cancelRpcSelection = target
      ? undefined
      : requestDelayedRefreshIdleCallback(
          runRpcSelection,
          1_500,
          1_000,
          FIRST_SCREEN_IDLE_MIN_DELAY_MS,
          'rpc-selection',
        );
    if (target) {
      runRpcSelection();
      readWalletConnection(target.provider, target.id, { requestAccounts: 'ifPermissioned' })
        .then((nextWallet) => {
          if (!nextWallet) {
            clearStoredWalletId();
            return;
          }
          setWallet(nextWallet);
          // 目前网络选择只开放 BSC；钱包在其他已配置链时仅显示网络不一致，不自动切换项目链。
          if (isSelectableChainId(nextWallet.chainId)) {
            storeChainId(nextWallet.chainId);
            setChainId(nextWallet.chainId);
          }
        })
        .catch(() => clearStoredWalletId());
    }
    return () => {
      active = false;
      cancelRpcSelection?.();
    };
  }, []);

  useEffect(() => {
    if (locale === 'en-US') return undefined;
    let cancelled = false;
    const cancelIdleLoad = requestLocaleLoadIdleCallback(() => {
      void loadLocaleMessages(locale).then(() => {
        if (!cancelled) setLocaleRevision((value) => value + 1);
      });
    });
    return () => {
      cancelled = true;
      cancelIdleLoad();
    };
  }, [locale]);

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
    applyTheme(themeMode);
  }, [themeMode]);

  useEffect(() => {
    if (!wallet) {
      setTradeRecords([]);
      return;
    }
    setTradeRecords(readTradeHistory(chainId, wallet.account));
  }, [chainId, wallet?.account]);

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
    void loadLocaleMessages(nextLocale).then(() => {
      setLocaleRevision((value) => value + 1);
    });
  };

  const connectWallet = async (selected?: WalletTarget): Promise<WalletState> => {
    const detected = selected ? wallets : await refreshWalletProviders();
    setWallets(detected);
    const target = selected ?? detected[0];
    if (!target) throw new Error(getWalletLaunchGuidance('injected'));
    const nextWallet = await requestWalletConnection(target.provider, target.id);
    storeWalletId(nextWallet.walletId);
    setWallet(nextWallet);
    if (isSelectableChainId(nextWallet.chainId)) {
      storeChainId(nextWallet.chainId);
      setChainId(nextWallet.chainId);
    }
    setWalletOpen(false);
    return nextWallet;
  };

  const openWalletDialog = () => {
    if (wallet) {
      setWalletDetailsOpen(true);
      return;
    }
    const detected = detectWalletProviders();
    setWallets(detected);
    void refreshWalletProviders();
    setWalletOpen(true);
  };

  const disconnectWallet = () => {
    clearStoredWalletId();
    setWallet(undefined);
    setWalletDetailsOpen(false);
  };

  const changeChain = (nextChainId: number) => {
    if (!isSelectableChainId(nextChainId)) return;
    storeChainId(nextChainId);
    setChainId(nextChainId);
    setNetworkOpen(false);
    if (!wallet || wallet.chainId === nextChainId) return;
    void switchWalletChain(wallet.provider, nextChainId)
      .then(() => setWallet((current) => (current ? { ...current, chainId: nextChainId } : current)))
      .catch(() => {
        // 用户拒绝或钱包不支持切链时不回滚项目链；提交交易前仍会再次要求切换。
      });
  };

  const recordTrade = (record: TradeRecord) => {
    setTradeRecords(saveTradeRecord(record));
  };

  const openHistory = () => {
    if (wallet) setTradeRecords(readTradeHistory(chainId, wallet.account));
    setHistoryOpen(true);
  };

  const clearCurrentHistory = () => {
    if (wallet) clearTradeHistory(chainId, wallet.account);
    setTradeRecords([]);
  };

  const renderRoute = () => {
    if (activeRoute.id === 'swap') {
      return (
        <SwapPage
          chainId={chainId}
          wallet={wallet}
          onWalletChange={setWallet}
          connectWallet={connectWallet}
          themeMode={themeMode}
          onThemeChange={changeTheme}
          onTradeRecorded={recordTrade}
          onOpenHistory={openHistory}
        />
      );
    }
    if (activeRoute.id === 'liquidity') {
      return LiquidityPage ? (
        <LiquidityPage
          chainId={chainId}
          wallet={wallet}
          themeMode={themeMode}
          onThemeChange={changeTheme}
          onChainActionRecorded={recordTrade}
        />
      ) : (
        <section class="route-loading">{t('Loading')}</section>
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
        onNavigate={navigateRoute}
        onOpenNetwork={() => setNetworkOpen(true)}
        onConnect={openWalletDialog}
        onLocaleChange={changeLocale}
      />
      {renderRoute()}
      {NetworkDialog ? (
        <NetworkDialog
          open={networkOpen}
          chains={SELECTABLE_CHAINS}
          chainId={chainId}
          onClose={() => setNetworkOpen(false)}
          onSelect={changeChain}
        />
      ) : null}
      {WalletDialog ? (
        <WalletDialog
          open={walletOpen}
          wallets={wallets}
          onClose={() => setWalletOpen(false)}
          onSelect={(target) => void connectWallet(target)}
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
    </main>
  );
}
