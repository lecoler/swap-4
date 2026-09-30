import type { ComponentType } from 'preact';
import type { QuoteSource } from '../../../domains/quotes/quote-source';
import type { SwapSubmitActionProps } from '../components/submit/SwapSubmitAction';
import type { TradeExecutionContext } from './execution';
import type { TradePreparationContext } from './preparation';
import type { TradeProtectionAdapter } from './protection';
import type { TradeFailure } from './failure';
import type { MarketDetailsProvider } from '../../../domains/trading/market-details';

/** 应用装配契约；领域报价注册器不依赖 UI 或具体提交实现。 */
export interface TradeMode {
  TradeButton: ComponentType<SwapSubmitActionProps>;
  protection?: TradeProtectionAdapter;
  submit(context: TradeExecutionContext): Promise<void>;
  preload?: () => Promise<unknown>;
  prepare?: (context: TradePreparationContext) => Promise<boolean>;
  describeError?: (error: unknown) => TradeFailure | Promise<TradeFailure>;
}

export interface SwapQuoteSource extends QuoteSource {
  loadMode?: () => Promise<TradeMode>;
  details?: MarketDetailsProvider;
}
