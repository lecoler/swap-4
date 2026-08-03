import type { TradeRecord } from '../../../domains/history/trade-history';
import type {
  InternalPoolMatch,
  InternalTradeExecution,
} from '../../../domains/quotes/internal/internal-pool-types';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import type { Token } from '../../../domains/routefi/types';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { ThemeMode } from '../../../../../shared/theme/theme';

export interface SwapAsyncContext {
  quoteKey: string;
  tokenInAddress: string;
  tokenOutAddress: string;
  account: string;
}

export interface SwapPageProps {
  chainId: number;
  wallet?: WalletState;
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

export interface InternalModeInitState {
  key: string;
  match: InternalPoolMatch;
  execution: InternalTradeExecution;
  raisedToken: Token;
  openFourRuntime?: OpenFourRuntime;
}
