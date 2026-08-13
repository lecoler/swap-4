import { WalletDialogView, type WalletOptionView } from '../../../shared/components/WalletDialogView';
import { t } from '../../../shared/i18n';
import type { SolanaWalletProviderInfo } from '../domains/wallet';

interface SolanaWalletDialogProps {
  open: boolean;
  providers: SolanaWalletProviderInfo[];
  onClose: () => void;
  onReselectNetwork: () => void;
  onSelect: (provider: SolanaWalletProviderInfo) => void | Promise<void>;
}

const WALLET_CATALOG: Array<Pick<SolanaWalletProviderInfo, 'id' | 'label'> & {
  iconSrc: string;
}> = [
  { id: 'phantom', label: 'Phantom', iconSrc: '/assets/wallets/solana/phantom.svg' },
  { id: 'backpack', label: 'Backpack', iconSrc: '/assets/wallets/solana/backpack.png' },
  { id: 'solflare', label: 'Solflare', iconSrc: '/assets/wallets/solana/solflare.svg' },
  { id: 'tokenpocket', label: 'TokenPocket', iconSrc: '/assets/wallets/solana/tokenpocket.svg' },
  { id: 'trust', label: 'Trust Wallet', iconSrc: '/assets/wallets/solana/trust.svg' },
  { id: 'coinbase', label: 'Coinbase Wallet', iconSrc: '/assets/wallets/solana/coinbase.svg' },
  { id: 'bitget', label: 'Bitget', iconSrc: '/assets/wallets/solana/bitget.svg' },
  { id: 'injected', label: 'Solana Wallet', iconSrc: '/assets/wallets/injected.svg' },
];

function walletDescription(id: SolanaWalletProviderInfo['id']): string {
  if (id === 'phantom') return t('Phantom Solana wallet provider');
  if (id === 'backpack') return t('Backpack multichain wallet');
  if (id === 'solflare') return t('Solflare Solana wallet');
  if (id === 'tokenpocket') return t('TokenPocket Solana wallet');
  if (id === 'trust') return t('Trust Wallet Solana connection');
  if (id === 'coinbase') return t('Coinbase Wallet Standard provider');
  if (id === 'bitget') return t('Bitget Wallet Solana provider');
  return t('Generic Solana injected provider');
}

export function SolanaWalletDialog(props: SolanaWalletDialogProps) {
  const providersById = new Map(props.providers.map((provider) => [provider.id, provider]));
  const options: WalletOptionView[] = WALLET_CATALOG.map((wallet) => {
    const provider = providersById.get(wallet.id);
    return {
      id: wallet.id,
      label: provider?.label ?? wallet.label,
      iconSrc: wallet.iconSrc,
      detected: Boolean(provider),
      description: walletDescription(wallet.id),
    };
  });

  return (
    <WalletDialogView
      open={props.open}
      options={options}
      note={t('Make sure you are using a trusted wallet environment.')}
      onClose={props.onClose}
      onReselectNetwork={props.onReselectNetwork}
      onSelect={(option) => {
        const provider = providersById.get(option.id as SolanaWalletProviderInfo['id']);
        return provider ? props.onSelect(provider) : undefined;
      }}
    />
  );
}
