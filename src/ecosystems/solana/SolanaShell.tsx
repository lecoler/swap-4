import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { NAV_ROUTES, type AppRoute } from '../../app/routes';
import { getSelectableNetworks, type SelectableNetwork } from '../../config/networks';
import { t, type Locale, getStoredLocale, setLocale } from '../../shared/i18n';
import { applyTheme, getStoredTheme, type ThemeMode } from '../../shared/theme/theme';
import { AppHeaderView } from '../../shared/components/AppHeaderView';
import { NetworkSelectionDialog } from '../../shared/components/NetworkSelectionDialog';
import { WalletDialogView, type WalletOptionView } from '../../shared/components/WalletDialogView';
import { WalletDetailsDialogView } from '../../shared/components/WalletDetailsDialogView';
import { TxToastView } from '../../shared/components/TxToastView';
import { TradeHistoryDialogView } from '../../shared/components/TradeHistoryDialogView';
import type { TxNotificationView, TradeHistoryRecordView } from '../../shared/tx/types';
import { createSolanaConnection } from './domains/client';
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
import {
  clearSolanaTradeHistory,
  readSolanaTradeHistory,
  solanaExplorerTxUrl,
  writeSolanaTradeRecord,
  type SolanaHistoryType,
  type SolanaTradeRecord,
} from './domains/trade-history';
import { SolanaSwapPage } from './pages/SolanaSwapPage';
import './solana.css';

interface SolanaShellProps {
  onSelectNetwork?: (network: SelectableNetwork) => void;
}

const SOLANA_NAV_ROUTES = [NAV_ROUTES[0]];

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
  const [activeRoute, setActiveRoute] = useState<AppRoute>(NAV_ROUTES[0]);
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [networkOpen, setNetworkOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletDetailsOpen, setWalletDetailsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [wallet, setWallet] = useState<ConnectedSolanaWallet>();
  const [providers, setProviders] = useState<SolanaWalletProviderInfo[]>(() => detectSolanaProviders());
  const [txNotifications, setTxNotifications] = useState<TxNotificationView[]>([]);
  const [tradeRecords, setTradeRecords] = useState<SolanaTradeRecord[]>([]);
  const manualDisconnectRef = useRef(false);
  const connection = useMemo(() => createSolanaConnection(), []);

  useEffect(() => {
    applyTheme(themeMode);
  }, [themeMode]);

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
    const nextWallet = await connectSolanaWallet(provider);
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
  };

  const selectNetwork = (network: SelectableNetwork) => {
    setNetworkOpen(false);
    props.onSelectNetwork?.(network);
  };

  const changeTheme = (mode: ThemeMode) => {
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
    chainIconSrc: '/assets/chains/sol.png',
    txId: record.signature,
    explorerUrl: record.signature ? solanaExplorerTxUrl(record.signature) : undefined,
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
        description: input.description,
        txId: input.signature,
        explorerUrl: input.signature ? solanaExplorerTxUrl(input.signature) : undefined,
      },
      ...items,
    ].slice(0, 4));

    if (!wallet || !input.signature || (input.status !== 'success' && input.status !== 'failed')) return;
    const now = Date.now();
    const record = writeSolanaTradeRecord({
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
    });
    setTradeRecords(record);
  };

  useEffect(() => {
    setTradeRecords(wallet ? readSolanaTradeHistory(wallet.address) : []);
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
    void restoreSolanaWallet(provider)
      .then((restored) => {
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
    <main class="app-shell solana-shell" data-connection-endpoint={connection.rpcEndpoint}>
      <AppHeaderView
        activeRoute={activeRoute}
        navRoutes={SOLANA_NAV_ROUTES}
        network={{ label: 'Solana', iconSrc: '/assets/chains/sol.png' }}
        wallet={{
          label: walletLabel,
          mobileLabel: wallet ? `...${wallet.address.slice(-4)}` : undefined,
          iconSrc: walletIconSrc,
          connected: Boolean(wallet),
        }}
        locale={locale}
        onNavigate={setActiveRoute}
        onOpenNetwork={() => setNetworkOpen(true)}
        onConnect={openWallet}
        onLocaleChange={changeLocale}
      />
      <SolanaSwapPage
        walletAddress={wallet?.address}
        provider={wallet?.provider}
        connection={connection}
        themeMode={themeMode}
        onThemeChange={changeTheme}
        onConnectWallet={openWallet}
        onOpenHistory={() => setHistoryOpen(true)}
        onTransaction={recordTransaction}
      />
      <NetworkSelectionDialog
        open={networkOpen}
        networks={getSelectableNetworks()}
        selectedKey="solana"
        selectedLabel={t('Current')}
        onClose={() => setNetworkOpen(false)}
        onSelect={selectNetwork}
      />
      <WalletDialogView
        open={walletOpen}
        options={buildSolanaWalletOptions(providers)}
        note={t('Make sure you are using a trusted wallet environment.')}
        onClose={() => setWalletOpen(false)}
        onSelect={(option) => void selectWallet(option)}
      />
      {wallet ? (
        <WalletDetailsDialogView
          open={walletDetailsOpen}
          wallet={{
            walletLabel: wallet.providerLabel,
            walletIconSrc,
            address: wallet.address,
            compactAddress: compactSolanaAddress(wallet.address),
            networkLabel: 'Solana',
            networkIconSrc: '/assets/chains/sol.png',
          }}
          onClose={() => setWalletDetailsOpen(false)}
          onDisconnect={disconnect}
        />
      ) : null}
      <TradeHistoryDialogView
        open={historyOpen}
        records={tradeRecords.map(toRecordView)}
        onClose={() => setHistoryOpen(false)}
        onClear={() => {
          if (!wallet) return;
          clearSolanaTradeHistory(wallet.address);
          setTradeRecords([]);
        }}
      />
      <TxToastView notifications={txNotifications} onDismiss={dismissNotification} />
    </main>
  );
}
