import type { Locale } from '../../../../../shared/i18n';
import type { ThemeMode } from '../../../../../shared/theme/theme';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { LimitWalletSession } from '../../../domains/limit-orders/wallet-session';

export interface SwapAsyncContext {
  quoteKey: string;
  tokenInAddress: string;
  tokenOutAddress: string;
  account: string;
}

export interface SwapPageProps {
  chainId: number;
  locale?: Locale;
  wallet?: WalletState;
  limitSession?: LimitWalletSession;
  onWalletChange: (wallet: WalletState) => void;
  connectWallet: () => Promise<WalletState>;
  themeMode?: ThemeMode;
  onThemeChange?: (mode: ThemeMode) => void;
  onTradeRecorded?: (record: TradeRecord) => void;
  onOpenHistory?: () => void;
  onPrimaryStaticContentReady?: () => void;
  onBlockingModalChange?: (open: boolean) => void;
  onQuoteCriticalWindowChange?: (active: boolean) => void;
}

export interface SwapPairBalanceResult {
  payBalance?: string;
  receiveBalance?: string;
}

export interface PostTxRefreshSnapshot {
  wallet: WalletState;
  tokenIn?: Token;
  tokenOut?: Token;
  poolKinds?: Record<string, HandlerPoolKind>;
  priceQuoteResult?: QuoteResult;
}
