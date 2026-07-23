import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import { QUOTE_ENGINE_ABI } from '../routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../routefi/onchain/config';
import { FeeMode } from '../routefi/onchain/types';
import type { RouteFiOnchainQuoteResult, RouteFiOnchainRoute } from '../routefi/onchain/types';
import type { Address, Token } from '../routefi/types';
import { getHandlerTaxSampleWei } from './handler-config';
import { areHandlerTaxRoutesPaired, reverseHandlerTaxRoute } from './handler-tax-route-pair';
import { isHandlerTaxExcludedToken } from './handler-tax-rules';
import type { HandlerPreparedTaxRoutes, HandlerTaxReverseRouteHashEntry } from './handler-types';

export interface HandlerTaxQuoteEntry {
  token: Token;
  quote: RouteFiOnchainQuoteResult;
}

export interface HandlerTaxBuyRouteHashFromSellEntry {
  token: Token;
  sellQuote: RouteFiOnchainQuoteResult;
  buyRoute: RouteFiOnchainRoute;
  routeHash: `0x${string}`;
}

export interface HandlerTaxBuyQuoteFromSellEntry extends HandlerTaxQuoteEntry {
  sellQuote: RouteFiOnchainQuoteResult;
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
  const sampleAmount = getHandlerTaxSampleWei(input.chainId);
  if (!sampleAmount) return undefined;
  return buildQuoteItem({
    ...input,
    id: input.id ?? `handler.taxBuyQuote.${target}`,
    amountIn: sampleAmount,
    feeMode: FeeMode.FROM_INPUT,
    tokenIn: ZERO_ADDRESS as Address,
    tokenOut: target,
  });
}

export function buildHandlerTaxBuyQuoteFromRouteItem(input: {
  chainId: number;
  targetToken: Token;
  route: RouteFiOnchainRoute;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<HandlerTaxQuoteEntry> | undefined {
  if (isHandlerTaxExcludedToken(input.targetToken)) return undefined;
  const config = getRouteFiOnchainConfig(input.chainId);
  const sampleAmount = getHandlerTaxSampleWei(input.chainId);
  if (!config.enabled || !sampleAmount) return undefined;
  const target = normalizeAddress(input.targetToken.address);
  return {
    id: input.id ?? `handler.taxBuyRouteQuote.${target}`,
    target: config.contracts.quoteEngine,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteRouteExactInput',
      args: [
        {
          tokenIn: ZERO_ADDRESS,
          tokenOut: target,
          amountIn: sampleAmount,
          amountOut: 0n,
          feeMode: FeeMode.FROM_INPUT,
        },
        input.route,
        config.defaultSlippageBps,
      ],
    }),
    decode: (returnData) => ({
      token: input.targetToken,
      quote: decodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: 'quoteRouteExactInput',
        data: returnData,
      }) as RouteFiOnchainQuoteResult,
    }),
  };
}

export function buildHandlerTaxBuyRouteHashFromSellQuoteItem(input: {
  chainId: number;
  targetToken: Token;
  sellQuote: RouteFiOnchainQuoteResult;
  baseToken: Address;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<HandlerTaxBuyRouteHashFromSellEntry> | undefined {
  if (
    isHandlerTaxExcludedToken(input.targetToken)
    || !input.sellQuote.ok
    || input.sellQuote.amountOut <= 0n
    || !hasValidRoute(input.sellQuote.route, normalizeAddress(input.targetToken.address), input.baseToken)
  ) return undefined;
  const config = getRouteFiOnchainConfig(input.chainId);
  if (!config.enabled) return undefined;
  const reversed = reverseHandlerTaxRoute(input.sellQuote.route);
  if (!reversed.ok) return undefined;
  const target = normalizeAddress(input.targetToken.address);
  return {
    id: input.id ?? `handler.taxBuyRouteHashFromSell.${target}`,
    target: config.contracts.quoteEngine,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'hashRoute',
      args: [reversed.route],
    }),
    decode: (returnData) => {
      const routeHash = decodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: 'hashRoute',
        data: returnData,
      });
      return {
        token: input.targetToken,
        sellQuote: input.sellQuote,
        buyRoute: { ...reversed.route, routeHash },
        routeHash,
      };
    },
  };
}

export function buildHandlerTaxBuyQuoteFromSellHashItem(input: {
  chainId: number;
  hashedRoute: HandlerTaxBuyRouteHashFromSellEntry;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<HandlerTaxBuyQuoteFromSellEntry> | undefined {
  if (/^0x0{64}$/i.test(input.hashedRoute.routeHash)) return undefined;
  const item = buildHandlerTaxBuyQuoteFromRouteItem({
    chainId: input.chainId,
    targetToken: input.hashedRoute.token,
    route: input.hashedRoute.buyRoute,
    id: input.id ?? `handler.taxBuyQuoteFromSell.${normalizeAddress(input.hashedRoute.token.address)}`,
    allowFailure: input.allowFailure,
  });
  if (!item) return undefined;
  return {
    ...item,
    decode: (returnData) => ({
      ...item.decode(returnData),
      sellQuote: input.hashedRoute.sellQuote,
    }),
  };
}

export function buildHandlerTaxReverseHashItem(input: {
  chainId: number;
  targetToken: Token;
  buyQuote: RouteFiOnchainQuoteResult;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<HandlerTaxReverseRouteHashEntry> | undefined {
  if (isHandlerTaxExcludedToken(input.targetToken) || !input.buyQuote.ok || input.buyQuote.amountOut <= 0n) {
    return undefined;
  }
  const config = getRouteFiOnchainConfig(input.chainId);
  if (!config.enabled) return undefined;
  const reversed = reverseHandlerTaxRoute(input.buyQuote.route);
  if (!reversed.ok) return undefined;
  const target = normalizeAddress(input.targetToken.address);

  return {
    id: input.id ?? `handler.taxReverseHash.${target}`,
    target: config.contracts.quoteEngine,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'hashRoute',
      args: [reversed.route],
    }),
    decode: (returnData) => {
      const routeHash = decodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: 'hashRoute',
        data: returnData,
      });
      return {
        token: input.targetToken,
        buyQuote: input.buyQuote,
        reverseRoute: { ...reversed.route, routeHash },
        routeHash,
      };
    },
  };
}

export function buildHandlerTaxReverseQuoteItem(input: {
  chainId: number;
  hashedRoute: HandlerTaxReverseRouteHashEntry;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<HandlerTaxQuoteEntry> | undefined {
  const { buyQuote, reverseRoute, routeHash, token } = input.hashedRoute;
  if (isHandlerTaxExcludedToken(token) || !buyQuote.ok || buyQuote.amountOut <= 0n || /^0x0{64}$/i.test(routeHash)) {
    return undefined;
  }
  const config = getRouteFiOnchainConfig(input.chainId);
  if (!config.enabled) return undefined;
  const target = normalizeAddress(token.address);

  return {
    id: input.id ?? `handler.taxReverseQuote.${target}`,
    target: config.contracts.quoteEngine,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: QUOTE_ENGINE_ABI,
      functionName: 'quoteRouteExactInput',
      args: [
        {
          tokenIn: target,
          tokenOut: ZERO_ADDRESS,
          amountIn: buyQuote.amountOut,
          amountOut: 0n,
          feeMode: FeeMode.FROM_OUTPUT,
        },
        reverseRoute,
        config.defaultSlippageBps,
      ],
    }),
    decode: (returnData) => ({
      token,
      quote: decodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: 'quoteRouteExactInput',
        data: returnData,
      }) as RouteFiOnchainQuoteResult,
    }),
  };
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
  baseToken: Address = ZERO_ADDRESS as Address,
): prepared is Required<HandlerPreparedTaxRoutes> {
  if (!prepared?.buyQuote.ok || prepared.buyQuote.amountOut <= 0n || !prepared.sellQuote?.ok) return false;
  return hasValidRoute(prepared.buyQuote.route, baseToken, targetToken)
    && hasValidRoute(prepared.sellQuote.route, targetToken, baseToken)
    && areHandlerTaxRoutesPaired(prepared.buyQuote.route, prepared.sellQuote.route);
}
