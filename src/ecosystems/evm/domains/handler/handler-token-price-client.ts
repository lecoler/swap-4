import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { createPublicReadClient } from '../rpc/public-read-client';
import type { Token } from '../routefi/types';
import type { RouteFiRpcEndpointValidationContext } from '../routefi/onchain/quote-rpc-client';
import { decodeHandlerTokenPrices, getHandlerTokenPrices } from './handler-prices';
import { detectHandlerPoolTypes } from './handler-pool-types';
import type { HandlerPoolKind } from './handler-types';

function uniqueTokens(tokens: readonly Token[]): Token[] {
  return Array.from(new Map(tokens.map((token) => [token.address.toLowerCase(), token])).values());
}

function isRouteFiPriceToken(
  chainId: number,
  token: Token,
  poolKinds: Record<string, HandlerPoolKind>,
): boolean {
  const address = token.address.toLowerCase();
  return poolKinds[address] === 'routefi'
    && address !== ZERO_ADDRESS
    && address !== getChain(chainId).wrappedNative?.address.toLowerCase();
}

async function validateHandlerPriceResponse(input: {
  chainId: number;
  tokens: readonly Token[];
  poolKinds: Record<string, HandlerPoolKind>;
  context: RouteFiRpcEndpointValidationContext;
}): Promise<void> {
  const returnData = input.context.response.data;
  if (!returnData || returnData === '0x') return;
  const decodedPrices = decodeHandlerTokenPrices({ tokens: input.tokens, returnData });
  const wrappedNative = getChain(input.chainId).wrappedNative?.address.toLowerCase();
  const zeroPriceTokens = input.tokens.filter((token) => {
    const address = token.address.toLowerCase();
    return input.poolKinds[address] === 'routefi'
      && address !== ZERO_ADDRESS
      && address !== wrappedNative
      && decodedPrices[address] === undefined;
  });
  if (!zeroPriceTokens.length) return;
  const { validateHandlerRouteFiZeroPrices } = await import('./handler-price-rpc-probe');
  await validateHandlerRouteFiZeroPrices({
    chainId: input.chainId,
    tokens: zeroPriceTokens,
    context: input.context,
  });
}

export class HandlerTokenPriceClient {
  async getTokenPrices(
    chainId: number,
    tokens: readonly Token[],
    poolKinds?: Record<string, HandlerPoolKind>,
  ): Promise<Record<string, number>> {
    const normalizedTokens = uniqueTokens(tokens);
    const resolvedPoolKinds = poolKinds ?? await detectHandlerPoolTypes({
      chainId,
      tokens: normalizedTokens.map((token) => token.address),
    });
    const usesRouteFiPricing = normalizedTokens.some((token) =>
      isRouteFiPriceToken(chainId, token, resolvedPoolKinds));
    const call = usesRouteFiPricing
      ? await this.createRouteFiPriceCall(chainId, normalizedTokens, resolvedPoolKinds)
      : this.createDirectPriceCall(chainId);
    return getHandlerTokenPrices({
      chainId,
      tokens: normalizedTokens,
      poolKinds: resolvedPoolKinds,
      client: { call },
    });
  }

  private createDirectPriceCall(chainId: number) {
    const client = createPublicReadClient(chainId);
    return ({ to, data }: { to: `0x${string}`; data: `0x${string}` }) =>
      client.call({ to, data, batch: false });
  }

  private async createRouteFiPriceCall(
    chainId: number,
    tokens: readonly Token[],
    poolKinds: Record<string, HandlerPoolKind>,
  ) {
    const { callRouteFiRpcWithFailover } = await import('../routefi/onchain/quote-rpc-client');
    return ({ to, data }: { to: `0x${string}`; data: `0x${string}` }) =>
      callRouteFiRpcWithFailover(chainId, { to, data }, {
        // Footer 延迟只记录真实 QuoteEngine 请求；Handler 轮询不覆盖该展示样本。
        recordLatency: false,
        validateResponse: (context) => validateHandlerPriceResponse({
          chainId,
          tokens,
          poolKinds,
          context,
        }),
      });
  }
}
