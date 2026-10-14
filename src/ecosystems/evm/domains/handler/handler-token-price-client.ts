import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { createPublicReadClient } from '../rpc/public-read-client';
import type { QuoteResult } from '../quotes/quote-source';
import type { Token } from '../trading/types';
import { handlerSupportsInternalAnchorPrice } from './handler-config';
import { getHandlerTokenPrices } from './handler-prices';
import type { HandlerPoolKind } from './handler-types';
import { isUnifiedSwapRuntime } from '../unified/core/chain-engine';
import { loadEvmChainRegistration } from '../../config/chain-registry';
import type { EvmChainFeatureLoaders } from '../../config/chain-registration';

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

export class HandlerTokenPriceClient {
  subscribePriceChanges(chainId:number, tokens:readonly Token[], listener:() => void, context?: { quoteResult?: QuoteResult }):() => void {
    let stopped = false, unsubscribe:(() => void) | undefined;
    void loadEvmChainRegistration(chainId).then(async (registration) => {
      const loader = (registration.loaders as EvmChainFeatureLoaders).tokenPrices;
      const provider = loader ? await loader() : undefined;
      if (!stopped) unsubscribe = provider?.subscribePriceChanges?.(chainId, uniqueTokens(tokens), listener, context);
    }).catch(() => undefined);
    return () => { stopped = true;unsubscribe?.(); };
  }
  async getTokenPrices(
    chainId: number,
    tokens: readonly Token[],
    poolKinds?: Record<string, HandlerPoolKind>,
    context?: { quoteResult?: QuoteResult },
  ): Promise<Record<string, number>> {
    const normalizedTokens = uniqueTokens(tokens);
    const priceLoader = ((await loadEvmChainRegistration(chainId)).loaders as EvmChainFeatureLoaders).tokenPrices;
    if (priceLoader) return (await priceLoader()).getTokenPrices(chainId, normalizedTokens, context);
    if (isUnifiedSwapRuntime(chainId)) {
      const { getBscUnifiedTokenPrices } = await import('../unified/chains/bsc/helper-client');
      return getBscUnifiedTokenPrices({
        tokens: normalizedTokens,
        poolKinds,
      });
    }
    if (context?.quoteResult?.sourceId === 'evm-v2-child') {
      const v2Tokens = normalizedTokens.filter((token) => token.v2Routing);
      const standardTokens = normalizedTokens.filter((token) => !token.v2Routing);
      const [{ getV2ChildTokenPrices }, standardPrices] = await Promise.all([
        import('../quotes/v2-child/v2-child-token-prices'),
        standardTokens.length
          ? this.getTokenPrices(chainId, standardTokens, poolKinds)
          : Promise.resolve({}),
      ]);
      const v2Prices = await getV2ChildTokenPrices(chainId, v2Tokens);
      return { ...standardPrices, ...v2Prices };
    }
    const internalAnchor = handlerSupportsInternalAnchorPrice(chainId);
    const resolvedPoolKinds: Record<string, HandlerPoolKind> = internalAnchor
      ? poolKinds ?? Object.fromEntries(
          normalizedTokens.map((token) => [token.address.toLowerCase(), 'routefi' as const]),
        )
      : poolKinds ?? await import('./handler-pool-types')
        .then(({ detectHandlerPoolTypes }) => detectHandlerPoolTypes({
          chainId,
          tokens: normalizedTokens.map((token) => token.address),
        }));
    const usesRouteFiPricing = internalAnchor || normalizedTokens.some((token) =>
      isRouteFiPriceToken(chainId, token, resolvedPoolKinds));
    const call = usesRouteFiPricing
      ? await this.createRouteFiPriceCall(chainId)
      : this.createDirectPriceCall(chainId);
    const prices = await getHandlerTokenPrices({
      chainId,
      tokens: normalizedTokens,
      poolKinds: resolvedPoolKinds,
      client: { call },
      quoteResult: context?.quoteResult,
    });
    if (!usesRouteFiPricing || internalAnchor) return prices;
    const missingRouteFiTokens = normalizedTokens.filter((token) => {
      return isRouteFiPriceToken(chainId, token, resolvedPoolKinds)
        && prices[token.address.toLowerCase()] === undefined;
    });
    if (!missingRouteFiTokens.length) return prices;
    const { recoverHandlerRouteFiPrices } = await import('./handler-routefi-price-fallback');
    const suppliedReferenceUsdPrice = this.findSuppliedReferenceUsdPrice({
      chainId,
      prices,
      tokens: normalizedTokens,
    });
    const recovered = await recoverHandlerRouteFiPrices({
      chainId,
      tokens: missingRouteFiTokens,
      referenceUsdPrice: suppliedReferenceUsdPrice,
      loadReferenceUsdPrice: suppliedReferenceUsdPrice === undefined
        ? () => this.readNativeReferenceUsdPrice(chainId, call)
        : undefined,
    });
    return { ...prices, ...recovered };
  }

  private createDirectPriceCall(chainId: number) {
    const client = createPublicReadClient(chainId);
    return ({ to, data }: { to: `0x${string}`; data: `0x${string}` }) =>
      client.call({ to, data, batch: false });
  }

  private async createRouteFiPriceCall(chainId: number) {
    const { callRouteFiRpcWithFailover } = await import('../routefi/onchain/quote-rpc-client');
    return ({ to, data }: { to: `0x${string}`; data: `0x${string}` }) =>
      callRouteFiRpcWithFailover(chainId, { to, data }, {
        // Footer 延迟只记录真实 QuoteEngine 请求；Handler 轮询不覆盖该展示样本。
        recordLatency: false,
      });
  }

  private findSuppliedReferenceUsdPrice(input: {
    chainId: number;
    prices: Record<string, number>;
    tokens: readonly Token[];
  }): number | undefined {
    const wrappedNativeAddress = getChain(input.chainId).wrappedNative?.address.toLowerCase();
    const suppliedReference = input.tokens.find((token) => {
      const address = token.address.toLowerCase();
      return address === ZERO_ADDRESS || address === wrappedNativeAddress;
    });
    const suppliedPrice = suppliedReference
      ? input.prices[suppliedReference.address.toLowerCase()]
      : undefined;
    return suppliedPrice;
  }

  private async readNativeReferenceUsdPrice(
    chainId: number,
    call: (input: { to: `0x${string}`; data: `0x${string}` }) => Promise<{ data?: `0x${string}` }>,
  ): Promise<number | undefined> {
    const chain = getChain(chainId);
    const nativeToken: Token = {
      chainId,
      address: ZERO_ADDRESS,
      symbol: chain.nativeCurrency.symbol,
      decimals: chain.nativeCurrency.decimals,
    };
    const referencePrices = await getHandlerTokenPrices({
      chainId,
      tokens: [nativeToken],
      poolKinds: { [ZERO_ADDRESS]: 'routefi' },
      client: { call },
    });
    return referencePrices[ZERO_ADDRESS];
  }
}
