import { useEffect, useState } from 'preact/hooks';
import { SUPPORTED_CHAINS } from '../config/chains';
import { routeFromHash } from '../app/router';
import { DEFAULT_ROUTE, type AppRoute } from '../app/routes';
import {
  clearTradeHistory,
  readTradeHistory,
  saveTradeRecord,
  type TradeRecord,
} from '../history/trade-history';
import { getStoredLocale, initLocale, setLocale, t, type Locale } from '../i18n';
import { applyTheme, getStoredTheme, storeTheme, type ThemeMode } from '../theme/theme';
import { detectWalletProviders } from '../wallet/providers';
import { readWalletConnection, requestWalletConnection } from '../wallet/eip1193';
import { getWalletLaunchGuidance } from '../wallet/wallet-launch';
import { clearStoredWalletId, getStoredWalletId, storeWalletId } from '../wallet/wallet-persistence';
import type { WalletState, WalletTarget } from '../wallet/wallet-types';
import { NetworkDialog } from '../ui/NetworkDialog';
import { WalletDialog } from '../ui/WalletDialog';
import { WalletDetailsDialog } from '../ui/WalletDetailsDialog';
import { SwapPage } from '../ui/SwapPage';
import { TradeHistoryDialog } from '../ui/TradeHistoryDialog';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { AppHeader } from './AppHeader';

export function AppShell() {
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => routeFromHash(window.location.hash));
  const [chainId, setChainId] = useState(56);
  const [wallets, setWallets] = useState<WalletTarget[]>([]);
  const [wallet, setWallet] = useState<WalletState>();
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletDetailsOpen, setWalletDetailsOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tradeRecords, setTradeRecords] = useState<TradeRecord[]>([]);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());

  useEffect(() => {
    const onHashChange = () => {
      const nextRoute = routeFromHash(window.location.hash);
      if (nextRoute.id === 'history') {
        setHistoryOpen(true);
        setActiveRoute(DEFAULT_ROUTE);
        window.history.replaceState(null, '', '#/swap');
        return;
      }
      setActiveRoute(nextRoute);
    };
    window.addEventListener('hashchange', onHashChange);
    if (!window.location.hash) window.location.hash = '#/swap';
    else onHashChange();
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const detected = detectWalletProviders();
    setWallets(detected);
    initLocale();
    const storedWalletId = getStoredWalletId();
    const target = detected.find((item) => item.id === storedWalletId);
    if (target) {
      readWalletConnection(target.provider, target.id)
        .then((nextWallet) => {
          if (nextWallet) setWallet(nextWallet);
          else clearStoredWalletId();
        })
        .catch(() => clearStoredWalletId());
    }
  }, []);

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
      setWallet((current) => (current ? { ...current, chainId: Number.parseInt(chainHex, 16) } : current));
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
  };

  const connectWallet = async (selected?: WalletTarget): Promise<WalletState> => {
    const detected = selected ? wallets : detectWalletProviders();
    setWallets(detected);
    const target = selected ?? detected[0];
    if (!target) throw new Error(getWalletLaunchGuidance('injected'));
    const nextWallet = await requestWalletConnection(target.provider, target.id);
    storeWalletId(nextWallet.walletId);
    setWallet(nextWallet);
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
    if (detected.length === 1) {
      void connectWallet(detected[0]);
      return;
    }
    setWalletOpen(true);
  };

  const disconnectWallet = () => {
    clearStoredWalletId();
    setWallet(undefined);
    setWalletDetailsOpen(false);
  };

  const changeChain = (nextChainId: number) => {
    setChainId(nextChainId);
    setNetworkOpen(false);
  };

  const recordTrade = (record: TradeRecord) => {
    setTradeRecords(saveTradeRecord(record));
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
          onTradeRecorded={recordTrade}
        />
      );
    }
    if (activeRoute.id === 'liquidity') {
      return (
        <PlaceholderPage title={t('pages.liquidityTitle')} body={t('pages.liquidityBody')} badge={t('app.soon')} />
      );
    }
    if (activeRoute.id === 'portfolio') {
      return <PlaceholderPage title={t('pages.portfolioTitle')} body={t('pages.portfolioBody')} badge={t('app.soon')} />;
    }
    return <PlaceholderPage title={t('pages.historyTitle')} body={t('pages.historyBody')} badge={t('app.soon')} />;
  };

  return (
    <main class="app-shell">
      <AppHeader
        activeRoute={activeRoute}
        chains={SUPPORTED_CHAINS}
        chainId={chainId}
        wallet={wallet}
        wallets={wallets}
        themeMode={themeMode}
        locale={locale}
        onOpenNetwork={() => setNetworkOpen(true)}
        onConnect={openWalletDialog}
        onOpenHistory={() => setHistoryOpen(true)}
        onThemeChange={changeTheme}
        onLocaleChange={changeLocale}
      />
      {renderRoute()}
      <NetworkDialog
        open={networkOpen}
        chains={SUPPORTED_CHAINS}
        chainId={chainId}
        onClose={() => setNetworkOpen(false)}
        onSelect={changeChain}
      />
      <WalletDialog
        open={walletOpen}
        wallets={wallets}
        onClose={() => setWalletOpen(false)}
        onSelect={(target) => void connectWallet(target)}
      />
      <WalletDetailsDialog
        open={walletDetailsOpen}
        wallet={wallet}
        onClose={() => setWalletDetailsOpen(false)}
        onDisconnect={disconnectWallet}
      />
      <TradeHistoryDialog
        open={historyOpen}
        records={tradeRecords}
        onClose={() => setHistoryOpen(false)}
        onClear={clearCurrentHistory}
      />
    </main>
  );
}
