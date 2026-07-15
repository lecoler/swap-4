import type { Token } from '../routefi/types';
import { createPublicReadClient } from '../rpc/public-read-client';
import { getHandlerTokenPrices } from './handler-prices';
import type { HandlerPoolKind } from './handler-types';

export class HandlerTokenPriceClient {
  async getTokenPrices(
    chainId: number,
    tokens: readonly Token[],
    poolKinds?: Record<string, HandlerPoolKind>,
  ): Promise<Record<string, number>> {
    const client = createPublicReadClient(chainId);
    return getHandlerTokenPrices({
      chainId,
      tokens,
      poolKinds,
      client: {
        call: ({ to, data }) => client.call({ to, data }),
      },
    });
  }
}
