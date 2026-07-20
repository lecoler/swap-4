import { encodeFunctionData, type Hex } from 'viem';
import { getChain } from '../../config/chains';
import { QUOTE_ENGINE_ABI } from '../routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import {
  classifyRouteFiRpcFailure,
  type RouteFiRpcEndpointValidationContext,
} from '../routefi/onchain/quote-rpc-client';
import type { Token } from '../routefi/types';

const PRICE_CAPABILITY_PROBE_AMOUNT_WEI = 10_000_000_000_000_000n;
const ZERO_PRICE_PROBE_COOLDOWN_MS = 30_000;
const acceptedZeroPriceProbes = new Map<string, number>();

function zeroPriceProbeKey(chainId: number, endpointId: string, tokenAddress: string): string {
  return `${chainId}:${endpointId}:${tokenAddress.toLowerCase()}`;
}

export function clearHandlerPriceRpcProbeStateForTests(): void {
  acceptedZeroPriceProbes.clear();
}

function buildRouteFiPriceProbe(chainId: number, token: Token): { to: `0x${string}`; data: Hex } | undefined {
  const config = getRouteFiOnchainConfig(chainId);
  const wrappedNative = getChain(chainId).wrappedNative;
  if (!config.enabled || !wrappedNative) return undefined;
  return {
    to: config.contracts.quoteEngine,
    data: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteBestExactInput',
      args: [{
        tokenIn: wrappedNative.address,
        tokenOut: token.address,
        amountIn: PRICE_CAPABILITY_PROBE_AMOUNT_WEI,
        amountOut: 0n,
        feeMode: 0,
      }, config.defaultSlippageBps],
    }),
  };
}

export async function validateHandlerRouteFiZeroPrices(input: {
  chainId: number;
  tokens: readonly Token[];
  context: RouteFiRpcEndpointValidationContext;
}): Promise<void> {
  for (const token of input.tokens) {
    const probeKey = zeroPriceProbeKey(input.chainId, input.context.endpoint.id, token.address);
    if ((acceptedZeroPriceProbes.get(probeKey) ?? 0) > Date.now()) continue;
    const probe = buildRouteFiPriceProbe(input.chainId, token);
    if (!probe) continue;
    try {
      await input.context.call(probe);
    } catch (error) {
      // 非空 revert 属于确定性业务结果，零价可以成立；只有节点能力/传输异常才触发备用节点。
      if (classifyRouteFiRpcFailure(error) === 'business') {
        acceptedZeroPriceProbes.set(probeKey, Date.now() + ZERO_PRICE_PROBE_COOLDOWN_MS);
        continue;
      }
      throw error;
    }
    acceptedZeroPriceProbes.set(probeKey, Date.now() + ZERO_PRICE_PROBE_COOLDOWN_MS);
  }
}
