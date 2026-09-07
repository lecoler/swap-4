import type { ComponentType } from 'preact';
import type { QuoteSource } from '../../../domains/quotes/quote-source';
import type { SwapSubmitActionProps } from '../components/submit/SwapSubmitAction';
import type { OnchainSubmitDependencies } from '../page/swap-onchain-submit-runtime';
import type { UseSwapSubmitInput } from '../page/swap-submit-runtime';

/** 应用装配契约；领域报价注册器不依赖 UI 或具体提交实现。 */
export interface TradeMode {
  TradeButton: ComponentType<SwapSubmitActionProps>;
  submit(dependencies: OnchainSubmitDependencies): Promise<void>;
  preload?: () => Promise<unknown>;
  prepare?: (getCurrent: () => UseSwapSubmitInput, deadline: number) => Promise<boolean>;
}

export interface SwapQuoteSource extends QuoteSource {
  loadMode?: () => Promise<TradeMode>;
}
