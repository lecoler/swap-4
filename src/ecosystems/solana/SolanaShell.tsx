import { useEffect, useMemo, useState } from 'preact/hooks';
import { NAV_ROUTES, type AppRoute } from '../../app/routes';
import { getSelectableNetworks, type SelectableNetwork } from '../../config/networks';
import { t, type Locale, getStoredLocale, setLocale } from '../../shared/i18n';
import { applyTheme, getStoredTheme, type ThemeMode } from '../../shared/theme/theme';
import { AppHeaderView } from '../../shared/components/AppHeaderView';
import { NetworkSelectionDialog } from '../../shared/components/NetworkSelectionDialog';
import { WalletDialogView, type WalletOptionView } from '../../shared/components/WalletDialogView';
import { WalletDetailsDialogView } from '../../shared/components/WalletDetailsDialogView';
import { createSolanaConnection } from './domains/client';
import {
  connectSolanaWallet,
  detectSolanaProviders,
  disconnectSolanaWallet,
  type ConnectedSolanaWallet,
  type SolanaWalletProviderInfo,
} from './domains/wallet';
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
  const [themeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [networkOpen, setNetworkOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletDetailsOpen, setWalletDetailsOpen] = useState(false);
  const [wallet, setWallet] = useState<ConnectedSolanaWallet>();
  const [providers, setProviders] = useState<SolanaWalletProviderInfo[]>(() => detectSolanaProviders());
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
  };

  const changeLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    setLocaleState(nextLocale);
  };

  const selectNetwork = (network: SelectableNetwork) => {
    setNetworkOpen(false);
    props.onSelectNetwork?.(network);
  };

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
      <SolanaSwapPage walletAddress={wallet?.address} onConnectWallet={openWallet} />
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
    </main>
  );
}
