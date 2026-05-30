import type { WalletTarget } from '../wallet/wallet-types';

interface WalletDialogProps {
  open: boolean;
  wallets: WalletTarget[];
  onClose: () => void;
  onSelect: (wallet: WalletTarget) => void;
}

export function WalletDialog(props: WalletDialogProps) {
  if (!props.open) return null;
  return (
    <div class="dialog-backdrop" role="dialog" aria-label="连接钱包">
      <div class="dialog">
        <div class="dialog-header">
          <h2>连接钱包</h2>
          <button class="icon-button" type="button" onClick={props.onClose}>
            x
          </button>
        </div>
        <div class="token-list">
          {props.wallets.map((wallet) => (
            <button class="token-item" key={wallet.id} type="button" onClick={() => props.onSelect(wallet)}>
              <span>
                <strong>{wallet.label}</strong>
                <div class="muted">{wallet.mobileExchangeApp ? '交易所/移动端 Web3 钱包' : '浏览器注入钱包'}</div>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
