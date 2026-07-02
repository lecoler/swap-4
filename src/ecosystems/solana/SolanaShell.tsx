import { useEffect, useMemo, useState } from 'preact/hooks';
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
  type ConnectedSolanaWallet,
  type SolanaWalletProviderInfo,
} from './domains/wallet';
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

function compactSolanaAddress(address: string): string {
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

function providerToWalletOption(provider: SolanaWalletProviderInfo): WalletOptionView {
  return {
    id: provider.id,
    label: provider.label,
    iconSrc: '/assets/chains/sol.png',
    detected: true,
    description: t('Browser injected wallet'),
  };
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
    setWallet(await connectSolanaWallet(provider));
    setWalletOpen(false);
  };

  const disconnect = () => {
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

  const walletLabel = wallet ? compactSolanaAddress(wallet.address) : t('Connect Wallet');

  return (
    <main class="app-shell solana-shell" data-connection-endpoint={connection.rpcEndpoint}>
      <AppHeaderView
        activeRoute={activeRoute}
        network={{ label: 'Solana', iconSrc: '/assets/chains/sol.png' }}
        wallet={{ label: walletLabel, mobileLabel: wallet ? `...${wallet.address.slice(-4)}` : undefined, connected: Boolean(wallet) }}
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
        options={providers.map(providerToWalletOption)}
        note={t('Make sure you are using a trusted wallet environment.')}
        onClose={() => setWalletOpen(false)}
        onSelect={(option) => void selectWallet(option)}
      />
      {wallet ? (
        <WalletDetailsDialogView
          open={walletDetailsOpen}
          wallet={{
            walletLabel: wallet.providerLabel,
            walletIconSrc: '/assets/chains/sol.png',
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
