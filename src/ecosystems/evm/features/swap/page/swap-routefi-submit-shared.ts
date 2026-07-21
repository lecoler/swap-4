import type { Address } from '../../../domains/routefi/types';
import type { RouteFiOnchainRawQuote } from '../../../domains/routefi/onchain/types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { SwapStatus } from '../tx/swap-machine';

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
  const raw = quote?.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  return raw?.config?.enabled ? raw.config.contracts.swapExecutor : undefined;
}
