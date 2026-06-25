import type { Token } from '../routefi/types';
import { getHandlerTokenPrices } from './handler-prices';
import type { HandlerPoolKind } from './handler-types';

export class HandlerTokenPriceClient {
  async getTokenPrices(
    chainId: number,
    tokens: readonly Token[],
    poolKinds?: Record<string, HandlerPoolKind>,
  ): Promise<Record<string, number>> {
    return getHandlerTokenPrices({ chainId, tokens, poolKinds });
  }
}
