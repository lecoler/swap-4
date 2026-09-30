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
  lastInternalQuoteResult?: QuoteResult;
}

export interface CurrentQuoteAmountOptions {
  quoteResult?: Pick<QuoteResult, 'inputAmount' | 'outputAmount' | 'provisional' | 'amountQuoteConfirmed' | 'previewRequest'>;
  editedSide: 'pay' | 'receive';
  activeAmountUnits?: string;
  context?: { chainId: number; tokenIn: string; tokenOut: string };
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
  if (!options.hasActiveAmount) return undefined;
  if (options.quoteResult) return options.quoteResult;
  return options.lastInternalQuoteResult?.internalDetails ? options.lastInternalQuoteResult : undefined;
}

// 金额输入事件发生在清理旧 quote 的 effect 之前，因此仅比较 requestKey 仍可能让旧报价
// 在一帧内参与新金额的价格影响计算。以用户主动编辑侧的链上数量再次校验，确保报价
// 与当前输入是同一份金额上下文；缺少完整数量的报价也不能参与价格影响。
export function isCurrentQuoteAmount(options: CurrentQuoteAmountOptions): boolean {
  if (options.quoteResult?.provisional && !options.quoteResult.amountQuoteConfirmed) return false;
  const request = options.quoteResult?.previewRequest, context = options.context;
  if (request && context && (request.chainId !== context.chainId
    || request.tokenIn.toLowerCase() !== context.tokenIn.toLowerCase()
    || request.tokenOut.toLowerCase() !== context.tokenOut.toLowerCase()
    || request.quoteSide !== (options.editedSide === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT'))) return false;
  const quoteAmount = options.editedSide === 'pay'
    ? options.quoteResult?.inputAmount
    : options.quoteResult?.outputAmount;
  if (!options.activeAmountUnits || !quoteAmount) return false;
  if (!options.quoteResult?.inputAmount || !options.quoteResult.outputAmount) return false;
  try {
    const activeAmount = BigInt(options.activeAmountUnits);
    return activeAmount > 0n && BigInt(quoteAmount) === activeAmount;
  } catch {
    return false;
  }
}
