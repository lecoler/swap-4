import { t } from '../../../../shared/i18n';
import type { FeeMode, PreviewQuote, PreviewRequest, Token } from '../trading/types';
import type { InternalQuoteIntent } from './internal/internal-pool-types';
import type { BscInternalAggregatorIntent } from './internal/aggregator/bsc-internal-aggregator-types';
import type { TradeExecutionAdapter, TradePresentation } from '../trading/trade-adapter';

export type QuoteSourceId =
  | 'native-wrap'
  | 'evm-v2-child'
  | 'unified-v7'
  | 'routefi'
  | 'fourmeme'
  | 'openfour'
  | 'flap'
  | 'cheese'
  | `external:${string}`;
export type QuoteSide = 'exactIn' | 'exactOut';

export interface QuoteRequestContext {
  chainId: number;
  account?: `0x${string}`;
  inputToken: Token;
  outputToken: Token;
  payAmount: string;
  receiveAmount: string;
  quoteSide: QuoteSide;
  slippageBps: number;
  feeMode: FeeMode;
  feeConfigVersion?: string;
  /** 仅用于可信税率下的 RouteFi Exact Output 兼容执行。 */
  exactOutTaxBps?: number;
  /** FourMeme / Flap / OpenFour 原生币路径必须绑定经过初始化确认的执行身份。 */
  internalIntent?: InternalQuoteIntent;
  /** BSC 内盘 Exact Input 聚合买入的独立执行身份。 */
  internalAggregatorIntent?: BscInternalAggregatorIntent;
}

export interface QuoteRequestOptions {
  signal?: AbortSignal;
  requestKey: string;
  /** 报价源可在最终结果前发布同 requestKey 的可执行过渡报价。 */
  onProgress?: (result: QuoteResult) => void;
}

export interface InternalQuoteDetails {
  kind: 'fourmeme' | 'flap' | 'openfour' | 'cheese';
  status?: number;
  launchTime?: number;
  taxRateText?: string;
  /** 当前方向的原始税率，不含滑点缓冲。 */
  autoSlippageTaxBps?: number;
  buyTaxBps?: number | null;
  sellTaxBps?: number | null;
  transferTaxBps?: number | null;
  progressRate?: number;
  availableAmount?: string;
  availableSymbol?: string;
  availableTokenAddress?: string;
  raisedAmount?: string;
  raisedSymbol?: string;
  raisedTokenAddress?: string;
  saleRaisedAmount?: string;
  aggregatorFeeAmount?: string;
  aggregatorFeeTokenAddress?: string;
  aggregatorFeeSymbol?: string;
}

export interface QuoteResult {
  marketDetails?: import('../trading/market-details').MarketDetailsSnapshot;
  sourceId: QuoteSourceId;
  presentation?: TradePresentation;
  requestKey: string;
  /** 完整寻路结束前由缓存 Route 生成的可执行过渡报价，不用于价格影响告警。 */
  provisional?: boolean;
  inputAmount?: string;
  outputAmount?: string;
  routeLabel: string;
  routeTokens: string[];
  dexType?: string;
  priceImpactPct?: number;
  minReceiveAmount?: string;
  maxPayAmount?: string;
  fixedPayAmount?: string;
  previewRequest?: PreviewRequest;
  preview?: PreviewQuote;
  internalDetails?: InternalQuoteDetails;
  raw: unknown;
}

export interface QuoteSource {
  id: QuoteSourceId;
  name: string;
  priority: number;
  execution?: TradeExecutionAdapter;
  supports(context: QuoteRequestContext): boolean | Promise<boolean>;
  quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult>;
}

export function isOnchainTradeQuote(quote: QuoteResult | undefined): quote is QuoteResult {
  return quote?.presentation?.executionKind === 'onchain';
}

export class QuoteUnsupportedError extends Error {
  constructor(message = t('This quote source does not support the current trade.')) {
    super(message);
    this.name = 'QuoteUnsupportedError';
  }
}

export function toPreviewQuoteSide(side: QuoteSide): 'EXACT_INPUT' | 'EXACT_OUTPUT' {
  return side === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT';
}
