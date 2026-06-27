export type WalletId = 'metamask' | 'tokenpocket' | 'okx' | 'binance' | 'gate' | 'injected';

export interface Eip1193Provider {
  request<T = unknown>(args: { method: string; params?: unknown[] | Record<string, unknown> }): Promise<T>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
  selectedAddress?: string;
  accounts?: string[];
  chainId?: string | number;
  isMetaMask?: boolean;
  isTokenPocket?: boolean;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  isBinance?: boolean;
  isBinanceWallet?: boolean;
  isGateWallet?: boolean;
  providers?: Eip1193Provider[];
}

export type WalletProviderSource = 'namespace' | 'eip6963' | 'window-ethereum';

export interface WalletTarget {
  id: WalletId;
  label: string;
  provider: Eip1193Provider;
  injected: boolean;
  source?: WalletProviderSource;
  rdns?: string;
  eip6963Name?: string;
  mobileExchangeApp?: boolean;
  extension?: boolean;
}

export interface WalletState {
  provider: Eip1193Provider;
  walletId: WalletId;
  account: `0x${string}`;
  chainId: number;
}
