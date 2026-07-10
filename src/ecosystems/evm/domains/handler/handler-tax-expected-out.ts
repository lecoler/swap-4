import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import { QUOTE_ENGINE_ABI } from '../routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import { FeeMode } from '../routefi/onchain/types';
import type { HandlerQuoteParams } from './handler-types';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { Address, Token } from '../routefi/types';
import { HANDLER_TAX_SAMPLE_WEI } from './handler-config';
import { isHandlerTaxExcludedToken } from './handler-tax-rules';

export interface HandlerTaxExpectedOutClient {
  simulateContract?(input: {
    address: Address;
    abi: typeof QUOTE_ENGINE_ABI;
    functionName: 'quoteBestExactInput';
    args: readonly [HandlerQuoteParams, number];
  }): Promise<{ result: { ok: boolean; amountOut: bigint } }>;
}

function normalizeAddress(address: string): Address {
  return address.toLowerCase() as Address;
}

export function buildHandlerTaxExpectedOutItem(input: {
  chainId: number;
  targetToken: Token;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<{ token: Token; expectedOut: bigint }> | undefined {
  if (isHandlerTaxExcludedToken(input.targetToken)) return undefined;
  const config = getRouteFiOnchainConfig(input.chainId);
  if (!config.enabled) return undefined;
  const target = normalizeAddress(input.targetToken.address);
  return {
    id: input.id ?? `handler.taxExpectedOut.${target}`,
    target: config.contracts.quoteEngine,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteBestExactInput',
      args: [
        {
          tokenIn: ZERO_ADDRESS as Address,
          tokenOut: target,
          amountIn: HANDLER_TAX_SAMPLE_WEI,
          amountOut: 0n,
          feeMode: FeeMode.FROM_OUTPUT,
        },
        config.defaultSlippageBps,
      ],
    }),
    decode: (returnData) => {
      const result = decodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: 'quoteBestExactInput',
        data: returnData,
      }) as { ok: boolean; amountOut: bigint };
      return { token: input.targetToken, expectedOut: result.ok ? result.amountOut : 0n };
    },
  };
}

export async function quoteHandlerTaxBuyExpectedOut(
  chainId: number,
  targetToken: Token,
  client: HandlerTaxExpectedOutClient,
): Promise<bigint> {
  const config = getRouteFiOnchainConfig(chainId);
  if (!config.enabled || !client.simulateContract) return 0n;
  try {
    const { result } = await client.simulateContract({
      address: config.contracts.quoteEngine,
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteBestExactInput',
      args: [
        {
          tokenIn: ZERO_ADDRESS as Address,
          tokenOut: normalizeAddress(targetToken.address),
          amountIn: HANDLER_TAX_SAMPLE_WEI,
          amountOut: 0n,
          feeMode: FeeMode.FROM_OUTPUT,
        },
        config.defaultSlippageBps,
      ],
    });
    return result.ok ? result.amountOut : 0n;
  } catch {
    return 0n;
  }
}
