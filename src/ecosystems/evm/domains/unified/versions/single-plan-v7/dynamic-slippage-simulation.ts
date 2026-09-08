import {
  decodeFunctionResult,
  encodeFunctionData,
  type Abi,
} from 'viem';
import { computeDynamicAutoSlippage } from '../../../quotes/dynamic-slippage';
import { getSwapRefreshIntervalMs, SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { BSC_UNIFIED_V7_PROFILE } from '../../chains/bsc/profile';
import { callUnifiedRpcWithFailover } from '../../core/rpc-client';
import { isUnifiedV7RawQuote, type UnifiedExecutionPlan } from '../../core/types';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI, UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI } from './abi';
import { buildUnifiedV7SwapTx } from './final-quote';
import {
  UNIFIED_DYNAMIC_DIAGNOSTIC_SLIPPAGE_BPS,
  UNIFIED_DYNAMIC_MARKET_BUFFER_BPS,
  unifiedDynamicSlippageAmountIn,
  type UnifiedDynamicSlippageRequest,
  type UnifiedDynamicSlippageSnapshot,
  type UnifiedDynamicSlippageState,
} from './dynamic-slippage';

const UNIFIED_DYNAMIC_CALL_GAS = 12_000_000n;
export type UnifiedDynamicSlippageSimulationOutcome =
  | { status: 'ready'; snapshot: UnifiedDynamicSlippageSnapshot }
  | Extract<UnifiedDynamicSlippageState, { status: 'blocked' }>
  | Extract<UnifiedDynamicSlippageState, { status: 'unavailable' }>;

const inFlightByScope = new Map<string, {
  identity: string;
  promise: Promise<UnifiedDynamicSlippageSimulationOutcome>;
}>();
const latestIdentityByScope = new Map<string, string>();

function unavailable(identity: string, now: () => number): UnifiedDynamicSlippageSimulationOutcome {
  return { status: 'unavailable', identity, retryAt: now() + SWAP_REFRESH_POLICY.simulationRetryMs };
}

async function executeUnifiedDynamicSlippageSimulation(
  request: UnifiedDynamicSlippageRequest,
  now: () => number,
): Promise<UnifiedDynamicSlippageSimulationOutcome> {
  try {
    if (!isUnifiedV7RawQuote(request.quote.raw)) return unavailable(request.identity, now);
    const raw = request.quote.raw;
    const amountIn = unifiedDynamicSlippageAmountIn(raw);
    if (
      (raw.mode === 'internal' && raw.quoteSide !== 'exactIn')
      || !amountIn
    ) return unavailable(request.identity, now);

    const diagnosticRequest = {
      tokenIn: raw.request.tokenIn,
      tokenOut: raw.request.tokenOut,
      amountIn,
      slippageBps: UNIFIED_DYNAMIC_DIAGNOSTIC_SLIPPAGE_BPS,
    };
    const quoteFunction = raw.mode === 'internal' ? 'quoteCachedInternalExactInputV7' : 'quoteCachedExactInputV7';
    const quoteData = encodeFunctionData({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI as Abi,
      functionName: quoteFunction,
      args: [diagnosticRequest, raw.executionPlan],
    });
    const quoted = await callUnifiedRpcWithFailover(request.chainId, {
      to: raw.quoteFacade,
      data: quoteData,
      gas: BSC_UNIFIED_V7_PROFILE.quoteCallGas,
    });
    if (!quoted.data || quoted.data === '0x') return unavailable(request.identity, now);
    const [ok, diagnosticPlan] = decodeFunctionResult({
      abi: UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI as Abi,
      functionName: quoteFunction,
      data: quoted.data,
    }) as readonly [boolean, UnifiedExecutionPlan, `0x${string}`];
    if (
      !ok
      || diagnosticPlan.expectedUserAmountOut <= 0n
      || diagnosticPlan.mainRoute.routeHash.toLowerCase() !== raw.executionPlan.mainRoute.routeHash.toLowerCase()
    ) return unavailable(request.identity, now);

    const diagnosticRaw = {
      ...raw,
      quoteSide: 'exactIn' as const,
      request: diagnosticRequest,
      plan: diagnosticPlan,
      executionPlan: diagnosticPlan,
      route: diagnosticPlan.mainRoute,
      params: {
        ...raw.params,
        amountIn: diagnosticRequest.amountIn,
        amountOut: 0n,
      },
      quote: {
        ...raw.quote,
        route: diagnosticPlan.mainRoute,
        amountIn: diagnosticRequest.amountIn,
        amountOut: diagnosticPlan.expectedUserAmountOut,
        amountOutMin: diagnosticPlan.userAmountOutMin,
        requiredAmountIn: diagnosticRequest.amountIn,
        maxAmountIn: diagnosticRequest.amountIn,
      },
    };
    const tx = buildUnifiedV7SwapTx(diagnosticRaw, request.inputToken, request.recipient, 1n);
    const simulated = await callUnifiedRpcWithFailover(request.chainId, {
      to: tx.to,
      data: tx.data,
      account: request.account,
      value: tx.value ? BigInt(tx.value) : undefined,
      gas: UNIFIED_DYNAMIC_CALL_GAS,
    });
    if (!simulated.data || simulated.data === '0x') return unavailable(request.identity, now);
    const simulatedAmountOut = decodeFunctionResult({
      abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
      functionName: 'swapExactInputV7',
      data: simulated.data,
    });
    if (typeof simulatedAmountOut !== 'bigint' || simulatedAmountOut <= 0n) {
      return {
        status: 'blocked',
        identity: request.identity,
        reason: 'zero-output',
        retryAt: now() + SWAP_REFRESH_POLICY.simulationRetryMs,
      };
    }
    const result = computeDynamicAutoSlippage({
      quotedAmountOut: diagnosticPlan.expectedUserAmountOut,
      simulatedAmountOut,
      marketBufferBps: UNIFIED_DYNAMIC_MARKET_BUFFER_BPS,
    });
    if (result.exceedsMaximum) {
      return {
        status: 'blocked',
        identity: request.identity,
        reason: 'slippage-too-high',
        retryAt: now() + SWAP_REFRESH_POLICY.simulationRetryMs,
        dynamicDeductionBps: result.dynamicDeductionBps,
        accountAutoSlippageBps: result.accountAutoSlippageBps,
      };
    }
    const createdAt = now();
    return {
      status: 'ready',
      snapshot: {
        schemaVersion: 1,
        identity: request.identity,
        scopeKey: request.scopeKey,
        chainId: request.chainId,
        account: request.account,
        quoteFacade: raw.quoteFacade,
        executor: raw.executor,
        tokenIn: raw.request.tokenIn,
        tokenOut: raw.request.tokenOut,
        amountIn: diagnosticRequest.amountIn.toString(),
        routeHash: diagnosticPlan.mainRoute.routeHash,
        recipient: request.recipient,
        profileRevision: raw.profileRevision,
        abiAdapterRevision: raw.abiAdapterRevision,
        allowanceContextKey: request.allowanceContextKey,
        allowanceRevision: request.allowanceRevision,
        diagnosticPlanHash: diagnosticPlan.planHash,
        quotedAmountOut: diagnosticPlan.expectedUserAmountOut.toString(),
        simulatedAmountOut: simulatedAmountOut.toString(),
        dynamicDeductionBps: result.dynamicDeductionBps,
        ...(raw.mode === 'internal' ? { taxBasis: 'additional' as const } : {}),
        marketBufferBps: UNIFIED_DYNAMIC_MARKET_BUFFER_BPS,
        accountAutoSlippageBps: result.accountAutoSlippageBps,
        createdAt,
        expiresAt: createdAt + getSwapRefreshIntervalMs(request.chainId, 'dynamicTax'),
      },
    };
  } catch {
    return unavailable(request.identity, now);
  }
}

export async function simulateUnifiedDynamicSlippage(
  request: UnifiedDynamicSlippageRequest,
  now: () => number = Date.now,
): Promise<UnifiedDynamicSlippageSimulationOutcome> {
  latestIdentityByScope.set(request.scopeKey, request.identity);
  while (true) {
    const current = inFlightByScope.get(request.scopeKey);
    if (!current) break;
    if (current.identity === request.identity) return current.promise;
    await current.promise.catch(() => undefined);
    if (latestIdentityByScope.get(request.scopeKey) !== request.identity) return unavailable(request.identity, now);
  }
  const promise = executeUnifiedDynamicSlippageSimulation(request, now).finally(() => {
    if (inFlightByScope.get(request.scopeKey)?.promise === promise) inFlightByScope.delete(request.scopeKey);
    if (latestIdentityByScope.get(request.scopeKey) === request.identity) latestIdentityByScope.delete(request.scopeKey);
  });
  inFlightByScope.set(request.scopeKey, { identity: request.identity, promise });
  return promise;
}

export function clearUnifiedDynamicSlippageSimulationForTests(): void {
  inFlightByScope.clear();
  latestIdentityByScope.clear();
}
