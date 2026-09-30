import type { TradeRecord } from '../../../domains/history/trade-history';
import type {
  InternalExecutionRoute,
  InternalNativeCapabilities,
  InternalPoolMatch,
  InternalQuoteIntent,
  InternalSettlementPreference,
  InternalTradeDirection,
} from '../../../domains/quotes/internal/internal-pool-types';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import type { CheeseRuntime } from '../../../domains/quotes/internal/cheese-quote-model';
import type { Token } from '../../../domains/trading/types';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { ThemeMode } from '../../../../../shared/theme/theme';
import type { Locale } from '../../../../../shared/i18n';
import type { BscInternalAggregatorIntent } from '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-types';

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
  detailsBinding?: import('../../../domains/trading/market-details').MarketDetailsBinding;
  key: string;
  match: InternalPoolMatch;
  raisedToken: Token;
  actualRaisedTokenAddress?: `0x${string}`;
  settlementPreference?: InternalSettlementPreference;
  settlementToken?: Token;
  direction?: InternalTradeDirection;
  executionRoute?: InternalExecutionRoute;
  nativeCapabilities?: InternalNativeCapabilities;
  sessionKey?: string;
  capabilityRevision?: string;
  quoteIntent?: InternalQuoteIntent;
  quoteIntentKey?: string;
  nativeToken?: Token;
  openFourRuntime?: OpenFourRuntime;
  cheeseRuntime?: CheeseRuntime;
  aggregatorExactInputEnabled?: boolean;
  aggregatorRouteRequiresOrdinaryLeg?: boolean;
  aggregatorIntent?: BscInternalAggregatorIntent;
  aggregatorIntentKey?: string;
}

export interface InternalSettlementPreferenceState {
  sessionKey: string;
  preference: InternalSettlementPreference;
}
