import {
  decodeFunctionResult,
  encodeFunctionData,
  type Abi,
  type Hex,
} from 'viem';
import type { AggregateReadItem } from '../../../rpc/aggregate-read-plan';
import type { Token } from '../../../routefi/types';
import type { HandlerPoolKind } from '../../../handler/handler-types';
import { openFourInitAbi } from '../../../quotes/internal/openfour-init-abi';
import {
  getUnifiedRouteCache,
  setUnifiedRouteCache,
  type UnifiedRouteCacheIdentity,
} from '../../core/route-cache';
import { createUnifiedQuoteRpcClient } from '../../core/rpc-client';
import type { UnifiedExecutionPlan } from '../../core/types';
import type { RouteFiOnchainRoute as UnifiedRoute } from '../../../routefi/onchain/types';
import {
  BSC_POOL_CLASSIFIER_V1_ABI,
  BSC_TOKEN_PRICE_LENS_V1_ABI,
} from './helper-abi';
import { BSC_UNIFIED_V7_PROFILE } from './profile';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../versions/single-plan-v7/abi';
import { buildUnifiedV7ChildRoutingHints } from '../../versions/single-plan-v7/child-routing-hints';

interface Classification {
  kind: number;
  quoteToken: `0x${string}`;
  marketState: number;
  diagnostics: bigint;
}

interface PriceResult {
  status: number;
  source: number;
  priceUsdMantissa: bigint;
  priceUsdExponent10: number;
  hasQuoteComparison: boolean;
  quoteSpotDeviationBps: bigint;
  routeOrigin: number;
  hasDiscoveredPlan: boolean;
  priceRouteReusable: boolean;
  discoveredPlan: UnifiedExecutionPlan;
}

const EMPTY_ROUTE: UnifiedRoute = {
  legs: [],
  poolHopCount: 0,
  routeHash: `0x${'0'.repeat(64)}`,
};

const CHILD_PRICE_ROUTE_PROBE_WEI = 1_000_000_000_000_000n;
const CHILD_PRICE_ROUTE_SLIPPAGE_BPS = 100;
const OPEN_FOUR_MIGRATED_PHASE = 3;
const OPEN_FOUR_PHASE_ITEM_PREFIX = 'openfour.tokenPhase.';

function poolKind(value: number): HandlerPoolKind {
  if (value === 1) return 'fourmeme';
  if (value === 2) return 'openfour';
  if (value === 3) return 'flap';
  if (value === 4) return 'cheese';
  return 'routefi';
}

function priceKind(value: HandlerPoolKind | undefined): number {
  if (value === 'fourmeme') return 1;
  if (value === 'openfour') return 2;
  if (value === 'flap') return 3;
  if (value === 'cheese') return 4;
  return 0;
}

function openFourPhaseItemId(address: string): string {
  return `${OPEN_FOUR_PHASE_ITEM_PREFIX}${address.toLowerCase()}`;
}

function normalizeOpenFourPhase(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'bigint') return undefined;
  const phase = Number(value);
  return Number.isSafeInteger(phase) && phase >= 0 ? phase : undefined;
}

export function buildBscOpenFourPhaseReadItems(
  tokens: readonly `0x${string}`[],
): AggregateReadItem<number>[] {
  return [...new Set(tokens.map((address) => address.toLowerCase() as `0x${string}`))]
    .sort()
    .map((address) => ({
      id: openFourPhaseItemId(address),
      target: address,
      allowFailure: true,
      callData: encodeFunctionData({
        abi: openFourInitAbi,
        functionName: 'tokenPhase',
      }),
      decode: (returnData: Hex) => Number(decodeFunctionResult({
        abi: openFourInitAbi,
        functionName: 'tokenPhase',
        data: returnData,
      })),
    }));
}

export function refineBscOpenFourPoolKinds(input: {
  poolKinds: Record<string, HandlerPoolKind>;
  phaseValues: Record<string, unknown>;
}): { poolKinds: Record<string, HandlerPoolKind>; phaseUnavailable: boolean } {
  const poolKinds = { ...input.poolKinds };
  let phaseUnavailable = false;
  for (const [address, kind] of Object.entries(poolKinds)) {
    if (kind !== 'openfour') continue;
    const phase = normalizeOpenFourPhase(input.phaseValues[openFourPhaseItemId(address)]);
    if (phase === undefined) {
      poolKinds[address] = 'routefi';
      phaseUnavailable = true;
      continue;
    }
    if (phase >= OPEN_FOUR_MIGRATED_PHASE) poolKinds[address] = 'routefi';
  }
  return { poolKinds, phaseUnavailable };
}

function scientificPrice(mantissa: bigint, exponent10: number): number | undefined {
  if (mantissa <= 0n || !Number.isInteger(exponent10)) return undefined;
  const value = Number(`${mantissa.toString()}e${exponent10}`);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function isCurrentPairRoute(tokens: readonly Token[], route: UnifiedRoute | undefined): route is UnifiedRoute {
  if (tokens.length !== 2 || !route?.legs.length || route.routeHash === EMPTY_ROUTE.routeHash) return false;
  const normalize = (address: string) => address.toLowerCase() === '0x0000000000000000000000000000000000000000'
    ? BSC_UNIFIED_V7_PROFILE.wrappedNative.toLowerCase()
    : address.toLowerCase();
  return normalize(route.legs[0]!.tokenIn) === normalize(tokens[0]!.address)
    && normalize(route.legs[route.legs.length - 1]!.tokenOut) === normalize(tokens[1]!.address);
}

function routeIdentity(
  token: `0x${string}`,
  mode: UnifiedRouteCacheIdentity['mode'] = 'standard',
): UnifiedRouteCacheIdentity {
  return {
    chainId: 56,
    protocolVersion: BSC_UNIFIED_V7_PROFILE.protocolVersion,
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
    tokenOut: token,
    quoteSide: 'exactIn',
    mode,
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
  };
}

function isReusablePricePlan(plan: UnifiedExecutionPlan, identity: UnifiedRouteCacheIdentity): boolean {
  const route = plan?.mainRoute;
  if (
    !route
    || !route.legs.length
    || route.poolHopCount <= 0
    || !route.routeHash
    || route.routeHash === EMPTY_ROUTE.routeHash
  ) return false;
  return route.legs[0]?.tokenIn.toLowerCase() === identity.tokenIn.toLowerCase()
    && route.legs[route.legs.length - 1]?.tokenOut.toLowerCase() === identity.tokenOut.toLowerCase();
}

async function discoverChildPricePlan(
  token: Token,
  identity: UnifiedRouteCacheIdentity,
): Promise<UnifiedExecutionPlan | undefined> {
  const hints = buildUnifiedV7ChildRoutingHints([token]);
  if (!hints.length) return undefined;
  try {
    const data = encodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      functionName: 'quoteChildExactInputV7',
      args: [{
        tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        tokenOut: token.address,
        amountIn: CHILD_PRICE_ROUTE_PROBE_WEI,
        slippageBps: CHILD_PRICE_ROUTE_SLIPPAGE_BPS,
      }, hints],
    });
    const response = await createUnifiedQuoteRpcClient(56).call({
      to: BSC_UNIFIED_V7_PROFILE.quoteFacade,
      data,
      gas: BSC_UNIFIED_V7_PROFILE.quoteCallGas,
      batch: false,
    });
    if (!response.data) return undefined;
    const [ok, plan] = decodeFunctionResult({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
      functionName: 'quoteChildExactInputV7',
      data: response.data,
    }) as readonly [boolean, UnifiedExecutionPlan, `0x${string}`];
    return ok && isReusablePricePlan(plan, identity) ? plan : undefined;
  } catch {
    // 子母币独立市价路径不可用时交给 PriceLens 返回 UNAVAILABLE，不影响同批其他代币。
    return undefined;
  }
}

export function buildBscUnifiedPoolClassificationReadItem(input: {
  tokens: readonly `0x${string}`[];
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<Record<string, HandlerPoolKind>> | undefined {
  if (!input.tokens.length) return undefined;
  const tokens = [...new Set(input.tokens.map((address) => address.toLowerCase() as `0x${string}`))].sort();
  return {
    id: input.id ?? 'handler.detectTokenPoolTypes',
    target: BSC_UNIFIED_V7_PROFILE.helpers.poolClassifier,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: BSC_POOL_CLASSIFIER_V1_ABI,
      functionName: 'classifyTokens',
      args: [tokens],
    }),
    decode: (returnData: Hex) => {
      const decoded = decodeFunctionResult({
        abi: BSC_POOL_CLASSIFIER_V1_ABI,
        functionName: 'classifyTokens',
        data: returnData,
      }) as readonly Classification[];
      return Object.fromEntries(tokens.map((address, index) => [address, poolKind(decoded[index]?.kind ?? 0)]));
    },
  };
}

export async function classifyBscUnifiedTokens(
  tokens: readonly `0x${string}`[],
): Promise<Record<string, HandlerPoolKind>> {
  const item = buildBscUnifiedPoolClassificationReadItem({ tokens, allowFailure: false });
  if (!item) return {};
  const response = await createUnifiedQuoteRpcClient(56).call({
    to: item.target,
    data: item.callData,
    batch: false,
  });
  if (!response.data) return {};
  const poolKinds = item.decode(response.data);
  const openFourTokens = Object.entries(poolKinds)
    .filter(([, kind]) => kind === 'openfour')
    .map(([address]) => address as `0x${string}`);
  const phaseItems = buildBscOpenFourPhaseReadItems(openFourTokens);
  if (!phaseItems.length) return poolKinds;
  const phaseValues: Record<string, unknown> = {};
  await Promise.all(phaseItems.map(async (phaseItem) => {
    try {
      const phaseResponse = await createUnifiedQuoteRpcClient(56).call({
        to: phaseItem.target,
        data: phaseItem.callData,
        batch: false,
      });
      if (phaseResponse.data) phaseValues[phaseItem.id] = phaseItem.decode(phaseResponse.data);
    } catch {
      // 无法确认阶段时按 PoolClassifier 的 fail-closed 规则回退普通 Unified。
    }
  }));
  return refineBscOpenFourPoolKinds({ poolKinds, phaseValues }).poolKinds;
}

export async function getBscUnifiedTokenPrices(input: {
  tokens: readonly Token[];
  poolKinds?: Record<string, HandlerPoolKind>;
  pairRoute?: UnifiedRoute;
}): Promise<Record<string, number>> {
  const tokens = [...new Map(input.tokens.map((token) => [token.address.toLowerCase(), token])).values()].slice(0, 2);
  if (!tokens.length) return {};
  const routeInputs = await Promise.all(tokens.map(async (token) => {
    const address = token.address.toLowerCase() as `0x${string}`;
    const kind = input.poolKinds?.[address];
    const routeCacheEligible = kind === undefined || kind === 'routefi';
    const identity = routeIdentity(address, token.v2Routing ? 'parent-child' : 'standard');
    const cached = routeCacheEligible
      ? await getUnifiedRouteCache(identity)
      : undefined;
    const cachedPlan = cached?.plan && 'mainRoute' in cached.plan
      && isReusablePricePlan(cached.plan, identity)
      ? cached.plan
      : undefined;
    const preparedPricePlan = routeCacheEligible && token.v2Routing && !cachedPlan
      ? await discoverChildPricePlan(token, identity)
      : undefined;
    return {
      cached,
      identity,
      preparedPricePlan,
      routeCacheEligible,
      request: {
        kind: priceKind(kind),
        token: address,
        cachedRoute: (cachedPlan ?? preparedPricePlan)?.mainRoute ?? EMPTY_ROUTE,
      },
    };
  }));
  const pairRoute = isCurrentPairRoute(tokens, input.pairRoute) ? input.pairRoute : undefined;
  const functionName = pairRoute ? 'getPairTokenPrices' : 'getTokenPrices';
  const data = encodeFunctionData({
    abi: BSC_TOKEN_PRICE_LENS_V1_ABI as Abi,
    functionName,
    args: pairRoute
      ? [BSC_UNIFIED_V7_PROFILE.quoteFacade, routeInputs.map((entry) => entry.request), pairRoute]
      : [BSC_UNIFIED_V7_PROFILE.quoteFacade, routeInputs.map((entry) => entry.request)],
  });
  const response = await createUnifiedQuoteRpcClient(56).call({
    to: BSC_UNIFIED_V7_PROFILE.helpers.tokenPriceLens,
    data,
    gas: 125_000_000n,
    batch: false,
  });
  if (!response.data) return {};
  const decoded = decodeFunctionResult({
    abi: BSC_TOKEN_PRICE_LENS_V1_ABI as Abi,
    functionName,
    data: response.data,
  });
  const results = (pairRoute ? (decoded as readonly [readonly PriceResult[], unknown])[0] : decoded) as readonly PriceResult[];
  const prices: Record<string, number> = {};
  await Promise.all(results.map(async (result, index) => {
    const token = tokens[index];
    if (!token || result.status !== 1) return;
    const value = scientificPrice(result.priceUsdMantissa, Number(result.priceUsdExponent10));
    if (value !== undefined) prices[token.address.toLowerCase()] = value;
    const routeInput = routeInputs[index];
    const discoveredPlan = routeInput?.preparedPricePlan
      ?? (result.hasDiscoveredPlan ? result.discoveredPlan : undefined);
    if (
      !routeInput?.routeCacheEligible
      || routeInput.cached?.origin === 'trade'
      || !result.priceRouteReusable
      || !discoveredPlan?.mainRoute?.routeHash
      || !isReusablePricePlan(discoveredPlan, routeInput.identity)
    ) return;
    await setUnifiedRouteCache({
      identity: routeInput.identity,
      plan: discoveredPlan,
      routeHash: discoveredPlan.mainRoute.routeHash,
      origin: 'price-lens',
      lastUsedAt: Date.now(),
      lastPriceBestDiscoveredAt: Date.now(),
    });
  }));
  return prices;
}
