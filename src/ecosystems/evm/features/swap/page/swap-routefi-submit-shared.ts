import type { Address } from '../../../domains/routefi/types';
import type { RouteFiOnchainRawQuote } from '../../../domains/routefi/onchain/types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { SwapStatus } from '../tx/swap-status';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';

export interface SubmittedAllowanceTarget {
  token: Address;
  spender: Address;
}

export class HandledRouteFiSubmitError extends Error {
  readonly nextStatus: SwapStatus;

  constructor(message: string, nextStatus: SwapStatus) {
    super(message);
    this.name = 'HandledRouteFiSubmitError';
    this.nextStatus = nextStatus;
  }
}

export function routeFiSpender(quote?: QuoteResult): `0x${string}` | undefined {
  if (isUnifiedV7RawQuote(quote?.raw)) return quote.raw.approvalSpender;
  const raw = quote?.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  return raw?.config?.enabled ? raw.config.contracts.swapExecutor : undefined;
}
