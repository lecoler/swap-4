import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import { QUOTE_ENGINE_ABI } from '../routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import { FeeMode } from '../routefi/onchain/types';
import type { RouteFiOnchainQuoteResult, RouteFiOnchainRoute } from '../routefi/onchain/types';
import type { Address, Token } from '../routefi/types';
import { HANDLER_TAX_SAMPLE_WEI } from './handler-config';
import { isHandlerTaxExcludedToken } from './handler-tax-rules';
import type { HandlerPreparedTaxRoutes, HandlerQuoteParams } from './handler-types';

export interface HandlerTaxQuoteClient {
  simulateContract?(input: {
    address: Address;
    abi: typeof QUOTE_ENGINE_ABI;
    functionName: 'quoteBestExactInput';
    args: readonly [HandlerQuoteParams, number];
  }): Promise<{ result: { ok: boolean; amountOut: bigint } }>;
}

export interface HandlerTaxQuoteEntry {
  token: Token;
  quote: RouteFiOnchainQuoteResult;
}

function normalizeAddress(address: string): Address {
  return address.toLowerCase() as Address;
}

function buildQuoteItem(input: {
  allowFailure?: boolean;
  amountIn: bigint;
  chainId: number;
  feeMode: FeeMode;
  id: string;
  targetToken: Token;
  tokenIn: Address;
  tokenOut: Address;
}): AggregateReadItem<HandlerTaxQuoteEntry> | undefined {
  if (isHandlerTaxExcludedToken(input.targetToken)) return undefined;
  const config = getRouteFiOnchainConfig(input.chainId);
  if (!config.enabled) return undefined;
  return {
    id: input.id,
    target: config.contracts.quoteEngine,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteBestExactInput',
      args: [
        {
          tokenIn: input.tokenIn,
          tokenOut: input.tokenOut,
          amountIn: input.amountIn,
          amountOut: 0n,
          feeMode: input.feeMode,
        },
        config.defaultSlippageBps,
      ],
    }),
    decode: (returnData) => ({
      token: input.targetToken,
      quote: decodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: 'quoteBestExactInput',
        data: returnData,
      }) as RouteFiOnchainQuoteResult,
    }),
  };
}

export function buildHandlerTaxBuyQuoteItem(input: {
  chainId: number;
  targetToken: Token;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<HandlerTaxQuoteEntry> | undefined {
  const target = normalizeAddress(input.targetToken.address);
  return buildQuoteItem({
    ...input,
    id: input.id ?? `handler.taxBuyQuote.${target}`,
    amountIn: HANDLER_TAX_SAMPLE_WEI,
    feeMode: FeeMode.FROM_INPUT,
    tokenIn: ZERO_ADDRESS as Address,
    tokenOut: target,
  });
}

export function buildHandlerTaxSellQuoteItem(input: {
  chainId: number;
  targetToken: Token;
  amountIn: bigint;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<HandlerTaxQuoteEntry> | undefined {
  const target = normalizeAddress(input.targetToken.address);
  if (input.amountIn <= 0n) return undefined;
  return buildQuoteItem({
    ...input,
    id: input.id ?? `handler.taxSellQuote.${target}`,
    feeMode: FeeMode.FROM_OUTPUT,
    tokenIn: target,
    tokenOut: ZERO_ADDRESS as Address,
  });
}

function hasValidRoute(route: RouteFiOnchainRoute, tokenIn: Address, tokenOut: Address): boolean {
  if (!route.legs.length || route.legs.length > 4 || route.poolHopCount <= 0 || /^0x0{64}$/i.test(route.routeHash)) {
    return false;
  }
  if (route.legs[0].tokenIn.toLowerCase() !== tokenIn.toLowerCase()) return false;
  if (route.legs[route.legs.length - 1]?.tokenOut.toLowerCase() !== tokenOut.toLowerCase()) return false;
  let poolHopCount = 0;
  for (let index = 0; index < route.legs.length; index += 1) {
    const leg = route.legs[index];
    poolHopCount += leg.poolHops;
    if (index + 1 < route.legs.length) {
      const next = route.legs[index + 1];
      if (leg.tokenOut.toLowerCase() !== next.tokenIn.toLowerCase()) return false;
    }
  }
  return poolHopCount === route.poolHopCount;
}

export function hasCompleteHandlerTaxRoutes(
  prepared: HandlerPreparedTaxRoutes | undefined,
  targetToken: Address,
): prepared is Required<HandlerPreparedTaxRoutes> {
  if (!prepared?.buyQuote.ok || prepared.buyQuote.amountOut <= 0n || !prepared.sellQuote?.ok) return false;
  return hasValidRoute(prepared.buyQuote.route, ZERO_ADDRESS as Address, targetToken)
    && hasValidRoute(prepared.sellQuote.route, targetToken, ZERO_ADDRESS as Address);
}

export async function quoteHandlerTaxBuyExpectedOut(
  chainId: number,
  targetToken: Token,
  client: HandlerTaxQuoteClient,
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
          feeMode: FeeMode.FROM_INPUT,
        },
        config.defaultSlippageBps,
      ],
    });
    return result.ok ? result.amountOut : 0n;
  } catch {
    return 0n;
  }
}
