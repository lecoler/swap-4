import { decodeFunctionResult } from 'viem';
import { getChain } from '../../../config/chains';
import { AUTO_SLIPPAGE_EXTRA_BPS } from '../../quotes/slippage-policy';
import { SWAP_EXECUTOR_ABI } from './abi';
import {
  buildRouteFiSwapTx,
  getRouteFiDeadline,
} from './final-quote';
import { isRouteFiOnchainRawQuote } from './quote-shape';
import { callRouteFiRpcWithFailover } from './quote-rpc-client';
import { isUnifiedV7RawQuote } from '../../unified/core/types';
import { buildUnifiedV7SwapTx } from '../../unified/versions/single-plan-v7/final-quote';
import { UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI } from '../../unified/versions/single-plan-v7/abi';
import {
  computeAccountAwareAutoSlippage,
  type AccountAwareOutputRequest,
  type AccountAwareOutputSnapshot,
  type AccountAwareOutputState,
} from './account-aware-output';

const ACCOUNT_AWARE_OUTPUT_CALL_GAS = 12_000_000n;
const ACCOUNT_AWARE_OUTPUT_RETRY_MS = 15_000;

export type AccountAwareOutputSimulationOutcome =
  | { status: 'ready'; snapshot: AccountAwareOutputSnapshot }
  | Extract<AccountAwareOutputState, { status: 'blocked' }>
  | Extract<AccountAwareOutputState, { status: 'unavailable' }>;

const inFlightByScope = new Map<string, {
  identity: string;
  promise: Promise<AccountAwareOutputSimulationOutcome>;
}>();
const latestIdentityByScope = new Map<string, string>();

function freshnessMs(chainId: number): number {
  const chain = getChain(chainId);
  return Math.min(30_000, Math.max(15_000, chain.expectedBlockTimeMs * 2));
}

async function executeAccountAwareOutputSimulation(
  request: AccountAwareOutputRequest,
  now: () => number,
): Promise<AccountAwareOutputSimulationOutcome> {
  try {
    if (isUnifiedV7RawQuote(request.quote.raw)) {
      const raw = request.quote.raw;
      if (raw.quoteSide !== 'exactIn') {
        return { status: 'unavailable', identity: request.identity, retryAt: now() + ACCOUNT_AWARE_OUTPUT_RETRY_MS };
      }
      const tx = buildUnifiedV7SwapTx(raw, request.inputToken, request.recipient, 1n);
      const response = await callRouteFiRpcWithFailover(request.chainId, {
        to: tx.to,
        data: tx.data,
        account: request.account,
        value: tx.value ? BigInt(tx.value) : undefined,
        gas: ACCOUNT_AWARE_OUTPUT_CALL_GAS,
      });
      if (!response.data || response.data === '0x') throw new Error('ACCOUNT_OUTPUT_EMPTY_RESULT');
      const simulatedAmountOut = decodeFunctionResult({
        abi: UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
        functionName: 'swapExactInputV7',
        data: response.data,
      });
      if (typeof simulatedAmountOut !== 'bigint' || simulatedAmountOut <= 0n) {
        return {
          status: 'blocked',
          identity: request.identity,
          reason: 'zero-output',
          retryAt: now() + ACCOUNT_AWARE_OUTPUT_RETRY_MS,
        };
      }
      const result = computeAccountAwareAutoSlippage({
        quotedAmountOut: request.quotedAmountOut,
        simulatedAmountOut,
      });
      if (result.exceedsMaximum) {
        return {
          status: 'blocked',
          identity: request.identity,
          reason: 'slippage-too-high',
          retryAt: now() + ACCOUNT_AWARE_OUTPUT_RETRY_MS,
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
          chainId: request.chainId,
          account: request.account,
          swapExecutor: raw.executor,
          tokenIn: raw.request.tokenIn,
          tokenOut: raw.request.tokenOut,
          amountIn: ('amountIn' in raw.request ? raw.request.amountIn : 0n).toString(),
          feeMode: 2,
          routeHash: raw.executionPlan.mainRoute.routeHash,
          recipient: request.recipient,
          seedQuoteKey: request.quote.requestKey,
          feeConfigVersion: getChain(request.chainId).feeConfigVersion,
          allowanceContextKey: request.allowanceContextKey,
          allowanceRevision: request.allowanceRevision,
          quotedAmountOut: request.quotedAmountOut.toString(),
          simulatedAmountOut: simulatedAmountOut.toString(),
          dynamicDeductionBps: result.dynamicDeductionBps,
          marketBufferBps: AUTO_SLIPPAGE_EXTRA_BPS,
          accountAutoSlippageBps: result.accountAutoSlippageBps,
          createdAt,
          expiresAt: createdAt + freshnessMs(request.chainId),
        },
      };
    }
    if (!isRouteFiOnchainRawQuote(request.quote.raw)) {
      return { status: 'unavailable', identity: request.identity, retryAt: now() + ACCOUNT_AWARE_OUTPUT_RETRY_MS };
    }
    const raw = request.quote.raw;
    const tx = buildRouteFiSwapTx(
      raw,
      request.inputToken,
      request.recipient,
      getRouteFiDeadline(raw, now),
      {
        amountOutMin: 1n,
        maxAmountIn: raw.quote.maxAmountIn,
        requiredInput: raw.params.amountIn,
      },
    );
    const response = await callRouteFiRpcWithFailover(request.chainId, {
      to: tx.to,
      data: tx.data,
      account: request.account,
      value: tx.value ? BigInt(tx.value) : undefined,
      gas: ACCOUNT_AWARE_OUTPUT_CALL_GAS,
    });
    if (!response.data || response.data === '0x') throw new Error('ACCOUNT_OUTPUT_EMPTY_RESULT');
    const simulatedAmountOut = decodeFunctionResult({
      abi: SWAP_EXECUTOR_ABI,
      functionName: 'swapExactInputWithRoute',
      data: response.data,
    });
    if (simulatedAmountOut <= 0n) {
      return {
        status: 'blocked',
        identity: request.identity,
        reason: 'zero-output',
        retryAt: now() + ACCOUNT_AWARE_OUTPUT_RETRY_MS,
      };
    }
    const result = computeAccountAwareAutoSlippage({
      quotedAmountOut: request.quotedAmountOut,
      simulatedAmountOut,
    });
    if (result.exceedsMaximum) {
      return {
        status: 'blocked',
        identity: request.identity,
        reason: 'slippage-too-high',
        retryAt: now() + ACCOUNT_AWARE_OUTPUT_RETRY_MS,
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
        chainId: request.chainId,
        account: request.account,
        swapExecutor: raw.config.contracts.swapExecutor,
        tokenIn: raw.params.tokenIn,
        tokenOut: raw.params.tokenOut,
        amountIn: raw.params.amountIn.toString(),
        feeMode: raw.params.feeMode,
        routeHash: raw.quote.route.routeHash,
        recipient: request.recipient,
        seedQuoteKey: request.quote.requestKey,
        feeConfigVersion: getChain(request.chainId).feeConfigVersion,
        allowanceContextKey: request.allowanceContextKey,
        allowanceRevision: request.allowanceRevision,
        quotedAmountOut: request.quotedAmountOut.toString(),
        simulatedAmountOut: simulatedAmountOut.toString(),
        dynamicDeductionBps: result.dynamicDeductionBps,
        marketBufferBps: AUTO_SLIPPAGE_EXTRA_BPS,
        accountAutoSlippageBps: result.accountAutoSlippageBps,
        createdAt,
        expiresAt: createdAt + freshnessMs(request.chainId),
      },
    };
  } catch {
    return { status: 'unavailable', identity: request.identity, retryAt: now() + ACCOUNT_AWARE_OUTPUT_RETRY_MS };
  }
}

export async function simulateAccountAwareOutput(
  request: AccountAwareOutputRequest,
  now: () => number = Date.now,
): Promise<AccountAwareOutputSimulationOutcome> {
  latestIdentityByScope.set(request.scopeKey, request.identity);
  // 同一 chain/account 只允许一个账户模拟。等待期间可能有更新的 identity 抢先入队，
  // 因此必须重新检查 map，不能在第一次 await 后直接覆盖仍在执行的请求。
  while (true) {
    const current = inFlightByScope.get(request.scopeKey);
    if (!current) break;
    if (current.identity === request.identity) return current.promise;
    await current.promise.catch(() => undefined);
    if (latestIdentityByScope.get(request.scopeKey) !== request.identity) {
      return {
        status: 'unavailable',
        identity: request.identity,
        retryAt: now() + ACCOUNT_AWARE_OUTPUT_RETRY_MS,
      };
    }
  }
  const promise = executeAccountAwareOutputSimulation(request, now).finally(() => {
    if (inFlightByScope.get(request.scopeKey)?.promise === promise) {
      inFlightByScope.delete(request.scopeKey);
    }
    if (latestIdentityByScope.get(request.scopeKey) === request.identity) {
      latestIdentityByScope.delete(request.scopeKey);
    }
  });
  inFlightByScope.set(request.scopeKey, { identity: request.identity, promise });
  return promise;
}

export function clearAccountAwareOutputSimulationForTests(): void {
  inFlightByScope.clear();
  latestIdentityByScope.clear();
}
