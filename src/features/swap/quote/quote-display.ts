import type { QuoteResult } from '../../../domains/quotes/quote-source';

export type QuoteDisplayMode = 'idle' | 'estimated' | 'confirming' | 'confirmed' | 'stale' | 'error';

export interface QuoteDisplayState {
  mode: QuoteDisplayMode;
  canSubmit: boolean;
  showInputSpinner: boolean;
}

export interface QuoteDisplayInput {
  hasActiveAmount: boolean;
  hasPreview: boolean;
  hasEstimate: boolean;
  isPreviewExecutable: boolean;
  isLoading: boolean;
  hasError: boolean;
}

export interface SelectDisplayQuoteResultOptions {
  hasActiveAmount: boolean;
  quoteResult?: QuoteResult;
  seedQuoteResult?: QuoteResult;
  lastInternalQuoteResult?: QuoteResult;
}

export function deriveQuoteDisplayState(input: QuoteDisplayInput): QuoteDisplayState {
  if (!input.hasActiveAmount) return { mode: 'idle', canSubmit: false, showInputSpinner: false };
  if (input.hasError && !input.hasPreview && !input.hasEstimate) {
    return { mode: 'error', canSubmit: false, showInputSpinner: false };
  }
  if (input.isPreviewExecutable) {
    return { mode: 'confirmed', canSubmit: true, showInputSpinner: false };
  }
  if (input.isLoading && input.hasEstimate) {
    return {
      mode: 'confirming',
      canSubmit: false,
      showInputSpinner: true,
    };
  }
  if (input.hasEstimate) {
    return {
      mode: 'estimated',
      canSubmit: false,
      showInputSpinner: false,
    };
  }
  if (input.hasPreview) {
    return {
      mode: 'stale',
      canSubmit: false,
      showInputSpinner: input.isLoading,
    };
  }
  return {
    mode: input.isLoading ? 'confirming' : 'idle',
    canSubmit: false,
    showInputSpinner: input.isLoading,
  };
}

// 内盘重新询价时会先进入本地估算，再等后台真实报价。
// 这段时间保留上一份内盘明细，避免进度条和募集信息闪烁消失。
export function selectDisplayQuoteResult(options: SelectDisplayQuoteResultOptions): QuoteResult | undefined {
  if (!options.hasActiveAmount) return options.seedQuoteResult;
  if (options.quoteResult) return options.quoteResult;
  return options.lastInternalQuoteResult?.internalDetails ? options.lastInternalQuoteResult : undefined;
}
