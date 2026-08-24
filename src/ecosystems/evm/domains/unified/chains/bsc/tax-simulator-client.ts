import {
  decodeFunctionResult,
  decodeErrorResult,
  encodeFunctionData,
  getAddress,
  type Abi,
  type Hex,
} from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import type { Token } from '../../../routefi/types';
import { createUnifiedQuoteRpcClient } from '../../core/rpc-client';
import type {
  UnifiedChildRoutingHint,
  UnifiedExactInputRequest,
  UnifiedExactOutputPlan,
  UnifiedExecutionPlan,
  UnifiedV7RawQuote,
} from '../../core/types';
import type { RouteFiOnchainRoute as UnifiedRoute } from '../../../routefi/onchain/types';
import { BSC_UNIFIED_TAX_SIMULATOR_V1_ABI } from './helper-abi';
import { BSC_UNIFIED_V7_PROFILE } from './profile';
import { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from '../../versions/single-plan-v7/abi';
import {
  buildUnifiedSimulatorEvidenceKey,
  readUnifiedSimulatorEvidence,
  writeUnifiedSimulatorEvidence,
} from '../../core/simulator-evidence-cache';
import {
  buildUnifiedTransferTaxEvidenceKey,
  readUnifiedTransferTaxEvidence,
  writeUnifiedTransferTaxEvidence,
} from '../../core/transfer-tax-evidence-cache';
import { UNIFIED_DYNAMIC_DIAGNOSTIC_SLIPPAGE_BPS } from '../../versions/single-plan-v7/dynamic-slippage';

export interface UnifiedPathTaxEvidence {
  expectedUserAmountOut: bigint;
  actualUserAmountOut: bigint;
  uncoveredPathTaxBps: number;
  actualAmountInA: bigint;
  fundingRouteHash: Hex;
  pathRouteHash: Hex;
}

export interface UnifiedTransferTaxEvidence {
  transferSent: bigint;
  transferReceived: bigint;
  transferTaxBps: number;
  actualAmountInA: bigint;
  fundingRouteHash: Hex;
  recipient: `0x${string}`;
}

const ZERO_HASH = `0x${'0'.repeat(64)}` as Hex;
const TAX_PROBE_QUOTE_GAS = 100_000_000n;
const TRANSFER_TAX_CACHE_MAX_AGE_MS = 15_000;
const transferTaxInFlight = new Map<string, Promise<UnifiedTransferTaxEvidence | undefined>>();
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
  const bases = [...new Map(token.v2Routing.additionalBaseAddresses
    .map(getAddress)
    .filter((address) => !excluded.has(address.toLowerCase()))
    .map((address) => [address.toLowerCase(), address] as const)).values()].slice(0, 8);
  return [{
    childToken: getAddress(token.address),
    router: getAddress(token.v2Routing.routerAddress),
    baseTokens: bases,
  }];
}

function transferFundingRevision(token: Token): string {
  const hints = childHints(token);
  if (!hints.length) return 'sample-v1:0.001-native:10%-transfer:best';
  const hintRevision = hints.map((routing) => [
    routing.childToken.toLowerCase(),
    routing.router.toLowerCase(),
    routing.baseTokens.map((address) => address.toLowerCase()).join(','),
  ].join(':')).join('|');
  return `sample-v1:0.001-native:10%-transfer:child:${hintRevision}`;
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

async function resolvePathSeedPlan(raw: UnifiedV7RawQuote): Promise<UnifiedExecutionPlan | undefined> {
  if (raw.mode === 'internal') return undefined;
  if (raw.quoteSide === 'exactIn') return raw.executionPlan;
  const exactOutputPlan = raw.plan as UnifiedExactOutputPlan;
  if (
    !('amountOut' in raw.request)
    || !('requiredAmountIn' in exactOutputPlan)
    || exactOutputPlan.requiredAmountIn <= 0n
  ) return undefined;

  // UnifiedTaxSimulatorV1 始终模拟 Exact Input。用户编辑接收框时，先把
  // Exact Output 的同一 mainRoute 以实际 requiredAmountIn 重报价成 Exact Input
  // probe，再交给 Simulator；不得把 Exact Output execution plan 伪装成测税 plan。
  const request: UnifiedExactInputRequest = {
    tokenIn: raw.request.tokenIn,
    tokenOut: raw.request.tokenOut,
    amountIn: exactOutputPlan.requiredAmountIn,
    slippageBps: raw.request.slippageBps,
  };
  const data = encodeFunctionData({
    abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI as Abi,
    functionName: 'quoteCachedExactInputV7',
    args: [request, raw.executionPlan],
  });
  const response = await createUnifiedQuoteRpcClient(56).call({
    to: raw.quoteFacade,
    data,
    gas: TAX_PROBE_QUOTE_GAS,
    batch: false,
  });
  if (!response.data || response.data === '0x') return undefined;
  const [ok, plan] = decodeFunctionResult({
    abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI as Abi,
    functionName: 'quoteCachedExactInputV7',
    data: response.data,
  }) as readonly [boolean, UnifiedExecutionPlan, Hex];
  if (
    !ok
    || plan.expectedUserAmountOut <= 0n
    || !plan.mainRoute.legs.length
    || plan.mainRoute.routeHash.toLowerCase() !== raw.executionPlan.mainRoute.routeHash.toLowerCase()
  ) return undefined;
  return plan;
}

export async function simulateBscUnifiedPathTax(input: {
  raw: UnifiedV7RawQuote;
  tokenIn: Token;
  tokenOut: Token;
  account?: `0x${string}`;
}): Promise<UnifiedPathTaxEvidence | undefined> {
  if (input.raw.mode === 'internal') return undefined;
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
  let pathSeedPlan: UnifiedExecutionPlan | undefined;
  try {
    pathSeedPlan = await resolvePathSeedPlan(input.raw);
  } catch {
    return undefined;
  }
  if (!pathSeedPlan) return undefined;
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
      pathSeedPlan,
      attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
    }],
  });
  try {
    await createUnifiedQuoteRpcClient(56).call({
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

export async function simulateBscUnifiedTransferTax(input: {
  raw: UnifiedV7RawQuote;
  token: Token;
  recipient: `0x${string}`;
  account?: `0x${string}`;
}): Promise<UnifiedTransferTaxEvidence | undefined> {
  if (
    input.raw.mode === 'internal'
    || input.raw.config.chainId !== BSC_UNIFIED_V7_PROFILE.chainId
    || input.token.address.toLowerCase() === ZERO_ADDRESS
  ) return undefined;

  const token = normalize(input.token.address);
  const recipient = getAddress(input.recipient);
  const cacheIdentity = {
    chainId: BSC_UNIFIED_V7_PROFILE.chainId,
    profileRevision: input.raw.profileRevision,
    abiAdapterRevision: input.raw.abiAdapterRevision,
    simulator: BSC_UNIFIED_V7_PROFILE.helpers.taxSimulator,
    quoteFacade: getAddress(input.raw.quoteFacade),
    executor: getAddress(input.raw.executor),
    token,
    recipient,
    fundingRevision: transferFundingRevision(input.token),
  };
  const cacheKey = buildUnifiedTransferTaxEvidenceKey(cacheIdentity);
  const inFlight = transferTaxInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const promise = (async () => {
    const cached = await readUnifiedTransferTaxEvidence<UnifiedTransferTaxEvidence>(
      cacheKey,
      TRANSFER_TAX_CACHE_MAX_AGE_MS,
    );
    if (cached) return cached;

    const data = encodeFunctionData({
      abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI as Abi,
      functionName: 'simulateTransferTax',
      args: [{
        quoteFacade: cacheIdentity.quoteFacade,
        executor: cacheIdentity.executor,
        token,
        recipient,
        slippageBps: UNIFIED_DYNAMIC_DIAGNOSTIC_SLIPPAGE_BPS,
        fundingMode: input.token.v2Routing ? 1 : 0,
        fundingSeedPlan: EMPTY_PLAN,
        fundingHints: childHints(input.token),
        attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
      }],
    });
    try {
      await createUnifiedQuoteRpcClient(BSC_UNIFIED_V7_PROFILE.chainId).call({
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
      try {
        const decoded = decodeErrorResult({
          abi: BSC_UNIFIED_TAX_SIMULATOR_V1_ABI as Abi,
          data: encoded,
        });
        if (decoded.errorName !== 'TransferTaxSimulationResult') return undefined;
        const args = decoded.args as readonly [bigint, bigint, bigint, bigint, Hex, `0x${string}`];
        const tax = Number(args[2]);
        if (
          !Number.isSafeInteger(tax)
          || tax < 0
          || tax > 10_000
          || getAddress(args[5]) !== recipient
        ) return undefined;
        const evidence: UnifiedTransferTaxEvidence = {
          transferSent: args[0],
          transferReceived: args[1],
          transferTaxBps: tax,
          actualAmountInA: args[3],
          fundingRouteHash: args[4],
          recipient,
        };
        await writeUnifiedTransferTaxEvidence({
          ...cacheIdentity,
          id: cacheKey,
          observedAt: Date.now(),
          evidence,
        });
        return evidence;
      } catch {
        return undefined;
      }
    }
  })().finally(() => {
    if (transferTaxInFlight.get(cacheKey) === promise) transferTaxInFlight.delete(cacheKey);
  });
  transferTaxInFlight.set(cacheKey, promise);
  return promise;
}

export function clearBscUnifiedTransferTaxInFlightForTests(): void {
  transferTaxInFlight.clear();
}
