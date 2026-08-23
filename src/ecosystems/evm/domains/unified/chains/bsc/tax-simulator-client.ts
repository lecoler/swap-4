import {
  decodeErrorResult,
  encodeFunctionData,
  getAddress,
  type Abi,
  type Hex,
} from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { getCommonTokens } from '../../../tokens/common-tokens';
import { createRouteFiQuoteRpcClient } from '../../../routefi/onchain/quote-rpc-client';
import type { Token } from '../../../routefi/types';
import type {
  UnifiedChildRoutingHint,
  UnifiedExecutionPlan,
  UnifiedV7RawQuote,
} from '../../core/types';
import type { RouteFiOnchainRoute as UnifiedRoute } from '../../../routefi/onchain/types';
import { BSC_UNIFIED_TAX_SIMULATOR_V1_ABI } from './helper-abi';
import { BSC_UNIFIED_V7_PROFILE } from './profile';
import {
  buildUnifiedSimulatorEvidenceKey,
  readUnifiedSimulatorEvidence,
  writeUnifiedSimulatorEvidence,
} from '../../core/simulator-evidence-cache';

export interface UnifiedPathTaxEvidence {
  expectedUserAmountOut: bigint;
  actualUserAmountOut: bigint;
  uncoveredPathTaxBps: number;
  actualAmountInA: bigint;
  fundingRouteHash: Hex;
  pathRouteHash: Hex;
}

const ZERO_HASH = `0x${'0'.repeat(64)}` as Hex;
const EMPTY_ROUTE: UnifiedRoute = { legs: [], poolHopCount: 0, routeHash: ZERO_HASH };
const EMPTY_PLAN: UnifiedExecutionPlan = {
  mainRoute: EMPTY_ROUTE,
  feeRoute: EMPTY_ROUTE,
  feeAnchor: ZERO_ADDRESS,
  feeSettlement: ZERO_ADDRESS,
  sourceFeeAmount: 0n,
  expectedUserAmountOut: 0n,
  userAmountOutMin: 0n,
  expectedSettledFee: 0n,
  feeAmountOutMin: 0n,
  behaviorFlags: 0n,
  planHash: ZERO_HASH,
};

function normalize(address: `0x${string}`): `0x${string}` {
  return getAddress(address === ZERO_ADDRESS ? BSC_UNIFIED_V7_PROFILE.wrappedNative : address);
}

function childHints(token: Token): UnifiedChildRoutingHint[] {
  if (!token.v2Routing) return [];
  const excluded = new Set([ZERO_ADDRESS, token.address.toLowerCase()]);
  const bases = [...new Map([
    ...getCommonTokens(56).map((item) => getAddress(item.address)),
    ...token.v2Routing.additionalBaseAddresses.map(getAddress),
  ].filter((address) => !excluded.has(address.toLowerCase()))
    .map((address) => [address.toLowerCase(), address] as const)).values()].slice(0, 8);
  return [{
    childToken: getAddress(token.address),
    router: getAddress(token.v2Routing.routerAddress),
    baseTokens: bases,
  }];
}

function revertData(error: unknown): Hex | undefined {
  let current: unknown = error;
  for (let depth = 0; current && depth < 8; depth += 1) {
    if (typeof current !== 'object') return undefined;
    const value = current as { data?: unknown; details?: unknown; cause?: unknown };
    if (typeof value.data === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(value.data)) return value.data as Hex;
    if (typeof value.details === 'string') {
      const match = value.details.match(/0x[0-9a-fA-F]{8,}/);
      if (match) return match[0] as Hex;
    }
    current = value.cause;
  }
  return undefined;
}

export async function simulateBscUnifiedPathTax(input: {
  raw: UnifiedV7RawQuote;
  tokenIn: Token;
  tokenOut: Token;
  account?: `0x${string}`;
}): Promise<UnifiedPathTaxEvidence | undefined> {
  if (input.raw.quoteSide !== 'exactIn' || input.raw.mode === 'internal') return undefined;
  const cacheIdentity = {
    chainId: 56,
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    simulator: BSC_UNIFIED_V7_PROFILE.helpers.taxSimulator,
    tokenIn: normalize(input.tokenIn.address),
    tokenOut: normalize(input.tokenOut.address),
    routeHash: input.raw.executionPlan.mainRoute.routeHash,
  };
  const cacheKey = buildUnifiedSimulatorEvidenceKey(cacheIdentity);
  const cached = await readUnifiedSimulatorEvidence<UnifiedPathTaxEvidence>(cacheKey, 15_000);
  if (cached) return cached;
  const data = encodeFunctionData({
    abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI as Abi,
    functionName: 'simulatePathTax',
    args: [{
      quoteFacade: input.raw.quoteFacade,
      executor: input.raw.executor,
      tokenIn: normalize(input.tokenIn.address),
      tokenOut: normalize(input.tokenOut.address),
      slippageBps: input.raw.request.slippageBps,
      fundingMode: input.tokenIn.v2Routing ? 1 : 0,
      fundingSeedPlan: EMPTY_PLAN,
      fundingHints: childHints(input.tokenIn),
      pathSeedPlan: input.raw.executionPlan,
      attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
    }],
  });
  try {
    await createRouteFiQuoteRpcClient(56).call({
      to: BSC_UNIFIED_V7_PROFILE.helpers.taxSimulator,
      data,
      account: input.account,
      gas: 120_000_000n,
      batch: false,
    });
    return undefined;
  } catch (error) {
    const encoded = revertData(error);
    if (!encoded) return undefined;
    const decoded = decodeErrorResult({ abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI as Abi, data: encoded });
    if (decoded.errorName !== 'PathTaxSimulationResult') return undefined;
    const args = decoded.args as readonly [bigint, bigint, bigint, bigint, Hex, Hex];
    const tax = Number(args[2]);
    if (!Number.isSafeInteger(tax) || tax < 0 || tax > 10_000) return undefined;
    const evidence = {
      expectedUserAmountOut: args[0],
      actualUserAmountOut: args[1],
      uncoveredPathTaxBps: tax,
      actualAmountInA: args[3],
      fundingRouteHash: args[4],
      pathRouteHash: args[5],
    };
    await writeUnifiedSimulatorEvidence({
      ...cacheIdentity,
      id: cacheKey,
      observedAt: Date.now(),
      evidence,
    });
    return evidence;
  }
}
