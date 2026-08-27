import { getAddress } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import type { Token } from '../../../routefi/types';
import type { UnifiedChildRoutingHint } from '../../core/types';

export function buildUnifiedV7ChildRoutingHints(
  tokens: readonly Token[],
): UnifiedChildRoutingHint[] {
  const children = [...new Map(tokens
    .filter((token) => token.v2Routing)
    .map((token) => [token.address.toLowerCase(), token] as const)).values()].slice(0, 2);

  return children.map((token) => {
    const childAddress = token.address.toLowerCase();
    return {
      childToken: getAddress(token.address),
      router: getAddress(token.v2Routing!.routerAddress),
      // V7 的 baseTokens 是该子币配置的母币候选。母币本身可以是交易端点，
      // 因此只排除 native sentinel 和子币自身。
      baseTokens: [...new Map(token.v2Routing!.additionalBaseAddresses
        .map((address) => getAddress(address))
        .filter((address) => address.toLowerCase() !== ZERO_ADDRESS
          && address.toLowerCase() !== childAddress)
        .map((address) => [address.toLowerCase(), address] as const)).values()].slice(0, 8),
    };
  });
}
