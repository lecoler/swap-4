import type { Token } from '../routefi/types';
import { getHandlerTokenPrices } from './handler-prices';

export class HandlerTokenPriceClient {
  async getTokenPrices(chainId: number, tokens: readonly Token[]): Promise<Record<string, number>> {
    return getHandlerTokenPrices({ chainId, tokens });
  }
}
