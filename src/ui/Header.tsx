import type { AppChain } from '../config/chains';
import type { WalletState, WalletTarget } from '../wallet/wallet-types';

interface HeaderProps {
  chains: AppChain[];
  chainId: number;
  wallet?: WalletState;
  wallets: WalletTarget[];
  onChainChange: (chainId: number) => void;
  onConnect: () => void;
}

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function Header(props: HeaderProps) {
  return (
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">R</span>
        <span class="brand-name">RouteFi Swap</span>
      </div>
      <div class="top-actions">
        <select
          class="select"
          value={String(props.chainId)}
          aria-label="选择网络"
          onChange={(event) => props.onChainChange(Number(event.currentTarget.value))}
        >
          {props.chains.map((chain) => (
            <option key={chain.id} value={chain.id}>
              {chain.name}
            </option>
          ))}
        </select>
        <button class="button primary" type="button" onClick={props.onConnect}>
          {props.wallet ? shortAddress(props.wallet.account) : props.wallets.length ? '连接钱包' : '打开钱包'}
        </button>
      </div>
    </header>
  );
}
