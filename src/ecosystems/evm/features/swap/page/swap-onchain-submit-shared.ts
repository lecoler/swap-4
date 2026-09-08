import type { Address } from '../../../domains/trading/types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { SwapStatus } from '../tx/swap-status';
import { quoteAllowanceSpender } from './swap-allowance-readiness';

export interface SubmittedAllowanceTarget {
  token: Address;
  spender: Address;
}

export class HandledOnchainSubmitError extends Error {
  readonly nextStatus: SwapStatus;

  constructor(message: string, nextStatus: SwapStatus) {
    super(message);
    this.name = 'HandledOnchainSubmitError';
    this.nextStatus = nextStatus;
  }
}

export function onchainSpender(quote?: QuoteResult): `0x${string}` | undefined {
  return quote ? quoteAllowanceSpender(quote) : undefined;
}
