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
        // Handler 当前价拥有独立轮询任务，必须直接调用 Handler，避免 viem
        // 将单项 eth_call 再包装成 Multicall3 aggregate3。
        call: ({ to, data }) => client.call({ to, data, batch: false }),
      },
    });
  }
}
