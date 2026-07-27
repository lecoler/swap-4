import {
  decodeFunctionResult,
  encodeFunctionData,
  formatUnits,
  getAddress,
} from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import { loadEvmChainFeatureProfiles } from '../../../config/chain-feature-profiles';
import { loadEvmChainRegistration } from '../../../config/chain-registry';
import { createPublicReadClient } from '../../rpc/public-read-client';
import type { Address, Token } from '../../routefi/types';
import { getCommonTokens } from '../../tokens/common-tokens';
import { loadCachedTokenList } from '../../tokens/static-token-list';
import { V2_ROUTING_HANDLER_ABI } from './v2-routing-abi';

function uniqueTokens(tokens: readonly Token[]): Token[] {
  return [...new Map(
    tokens.map((token) => [token.address.toLowerCase(), token]),
  ).values()];
}

export async function getV2ChildTokenPrices(
  chainId: number,
  tokens: readonly Token[],
): Promise<Record<string, number>> {
  const targets = uniqueTokens(tokens).filter((token) => token.v2Routing);
  if (!targets.length) return {};
  const [registration, profiles, tokenList] = await Promise.all([
    loadEvmChainRegistration(chainId),
    loadEvmChainFeatureProfiles(chainId, ['handlerProfile']),
    loadCachedTokenList(chainId),
  ]);
  const handler = profiles.handlerProfile?.v2RoutingHandler;
  if (!handler || handler.status !== 'deployed') return {};
  const wrappedNative = registration.core.wrappedNative.address.toLowerCase();
  const tokenByAddress = new Map(
    tokenList.map((token) => [token.address.toLowerCase(), token]),
  );
  const commonTokens = getCommonTokens(chainId);
  const requests = targets.map((target) => {
    const excluded = new Set([ZERO_ADDRESS, wrappedNative, target.address.toLowerCase()]);
    const bases = new Map<string, { token: Address; decimals: number }>();
    const candidates = [
      ...commonTokens,
      ...(target.v2Routing?.additionalBaseAddresses ?? [])
        .map((address) => tokenByAddress.get(address.toLowerCase()))
        .filter((token): token is Token => Boolean(token)),
    ];
    for (const token of candidates) {
      const key = token.address.toLowerCase();
      if (excluded.has(key) || bases.has(key)) continue;
      bases.set(key, {
        token: getAddress(token.address),
        decimals: token.decimals,
      });
    }
    return {
      router: getAddress(target.v2Routing!.routerAddress),
      targetToken: {
        token: getAddress(target.address),
        decimals: target.decimals,
      },
      baseTokens: [...bases.values()],
    };
  });
  const data = encodeFunctionData({
    abi: V2_ROUTING_HANDLER_ABI,
    functionName: 'getV2TokenUsdPrices',
    args: [requests],
  });
  const response = await createPublicReadClient(chainId).call({
    to: handler.address,
    data,
    batch: false,
  });
  if (!response.data) return {};
  const results = decodeFunctionResult({
    abi: V2_ROUTING_HANDLER_ABI,
    functionName: 'getV2TokenUsdPrices',
    data: response.data,
  }) as readonly {
    status: number;
    priceUsdX18: bigint;
    path: readonly Address[];
  }[];
  const prices: Record<string, number> = {};
  results.forEach((result, index) => {
    if (Number(result.status) !== 1 || result.priceUsdX18 <= 0n) return;
    const price = Number(formatUnits(result.priceUsdX18, 18));
    if (Number.isFinite(price) && price > 0) {
      prices[targets[index].address.toLowerCase()] = price;
    }
  });
  return prices;
}
