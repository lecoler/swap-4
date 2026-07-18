import { QUOTE_DEBOUNCE_MS } from '../page/swap-page-constants';

export const COLD_QUOTE_BURST_WINDOW_MS = 400;

export interface QuoteInputBurstState {
  pairKey: string;
  lastInputAt: number;
}

export interface QuoteRequestDelayDecision {
  delayMs: number;
  nextBurst: QuoteInputBurstState;
}

export function resolveQuoteRequestDelay(input: {
  hasUsableRate: boolean;
  pairKey: string;
  now: number;
  previousBurst?: QuoteInputBurstState;
}): QuoteRequestDelayDecision {
  const sameBurst = Boolean(
    input.previousBurst
    && input.previousBurst.pairKey === input.pairKey
    && input.now - input.previousBurst.lastInputAt <= COLD_QUOTE_BURST_WINDOW_MS,
  );
  return {
    delayMs: input.hasUsableRate || sameBurst ? QUOTE_DEBOUNCE_MS : 0,
    nextBurst: { pairKey: input.pairKey, lastInputAt: input.now },
  };
}
