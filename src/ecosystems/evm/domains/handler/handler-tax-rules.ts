import { ZERO_ADDRESS } from '../../config/chains';
import { isBaseToken } from '../routefi/onchain/fee-mode';
import type { Token } from '../routefi/types';
import { isHandlerSupportedChain } from './handler-config';

export interface HandlerTaxResult {
  status: 'success' | 'unavailable' | 'failed';
  buyTaxBps: number | null;
  sellTaxBps: number | null;
  transferTaxBps: number | null;
  failedStage: number;
  statusBits: number;
  simulationMode?: 'paired-route' | 'independent-route';
  freshness?: 'fresh' | 'stale';
  readiness?: 'trusted-exact' | 'bootstrap' | 'display-only';
  /** 仅在组合结果当前交易方向的全部税率组成均具备可执行级新鲜证据时提供。 */
  trustedBuyTaxBps?: number;
}

export interface HandlerPairTaxInput {
  tokenInTax: HandlerTaxResult;
  tokenOutTax: HandlerTaxResult;
}

export function unavailableHandlerTaxResult(): HandlerTaxResult {
  return {
    status: 'unavailable',
    buyTaxBps: null,
    sellTaxBps: null,
    transferTaxBps: null,
    failedStage: 0,
    statusBits: 0,
  };
}

export function failedHandlerTaxResult(): HandlerTaxResult {
  return {
    ...unavailableHandlerTaxResult(),
    status: 'failed',
  };
}

export function commonTokenTaxResult(): HandlerTaxResult {
  return {
    status: 'success',
    buyTaxBps: 0,
    sellTaxBps: 0,
    transferTaxBps: 0,
    failedStage: 0,
    statusBits: 7,
    freshness: 'fresh',
    readiness: 'trusted-exact',
  };
}

type HandlerTaxComponent = 'buyTaxBps' | 'sellTaxBps' | 'transferTaxBps';

const HANDLER_TAX_COMPONENT_BITS: Record<HandlerTaxComponent, number> = {
  buyTaxBps: 1,
  sellTaxBps: 2,
  transferTaxBps: 4,
};

function hasMeasuredHandlerTaxComponent(
  result: HandlerTaxResult,
  component: HandlerTaxComponent,
): boolean {
  const value = result[component];
  return (result.statusBits & HANDLER_TAX_COMPONENT_BITS[component]) !== 0
    && value !== null
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 10_000;
}

/**
 * Handler 可以在完成买入或转账后，于无关的后续阶段失败。已完成阶段仍是可缓存、
 * 可按方向消费的链上实测证据；没有任何有效阶段位的失败才属于负缓存。
 */
export function hasMeasuredHandlerTaxEvidence(result: HandlerTaxResult): boolean {
  return hasMeasuredHandlerTaxComponent(result, 'buyTaxBps')
    || hasMeasuredHandlerTaxComponent(result, 'sellTaxBps')
    || hasMeasuredHandlerTaxComponent(result, 'transferTaxBps');
}

function hasTrustedHandlerTaxComponent(
  result: HandlerTaxResult,
  component: HandlerTaxComponent,
): boolean {
  return result.freshness === 'fresh'
    && result.readiness === 'trusted-exact'
    && hasMeasuredHandlerTaxComponent(result, component);
}

function addTaxBps(left: number | null, right: number | null): number | null {
  if (left === null || right === null) return null;
  return left + right;
}

export function combinePairTax(input: HandlerPairTaxInput): HandlerTaxResult {
  const failedStage = input.tokenInTax.failedStage || input.tokenOutTax.failedStage;
  const status =
    input.tokenInTax.status === 'failed' || input.tokenOutTax.status === 'failed'
      ? 'failed'
      : input.tokenInTax.status === 'unavailable' || input.tokenOutTax.status === 'unavailable'
        ? 'unavailable'
        : 'success';

  const readinessValues = [input.tokenInTax.readiness, input.tokenOutTax.readiness].filter(Boolean);
  const readiness = readinessValues.includes('display-only')
    ? 'display-only'
    : readinessValues.includes('bootstrap')
      ? 'bootstrap'
      : readinessValues.includes('trusted-exact')
        ? 'trusted-exact'
        : undefined;
  const freshness = input.tokenInTax.freshness === 'stale' || input.tokenOutTax.freshness === 'stale'
    ? 'stale'
    : 'fresh';
  const buyTaxBps = addTaxBps(input.tokenInTax.sellTaxBps, input.tokenOutTax.buyTaxBps);
  const trustedBuyTaxBps = hasTrustedHandlerTaxComponent(input.tokenInTax, 'sellTaxBps')
    && hasTrustedHandlerTaxComponent(input.tokenOutTax, 'buyTaxBps')
    && Number.isSafeInteger(buyTaxBps)
    && (buyTaxBps ?? 0) > 0
    && (buyTaxBps ?? 0) < 10_000
      ? buyTaxBps as number
      : undefined;

  return {
    status,
    buyTaxBps,
    sellTaxBps: addTaxBps(input.tokenInTax.buyTaxBps, input.tokenOutTax.sellTaxBps),
    transferTaxBps: addTaxBps(input.tokenInTax.transferTaxBps, input.tokenOutTax.transferTaxBps),
    failedStage,
    statusBits: input.tokenInTax.statusBits | input.tokenOutTax.statusBits,
    freshness,
    readiness,
    simulationMode: input.tokenInTax.simulationMode ?? input.tokenOutTax.simulationMode,
    ...(trustedBuyTaxBps === undefined ? {} : { trustedBuyTaxBps }),
  };
}

export function isHandlerTaxExcludedToken(token: Token | undefined): boolean {
  if (!token || !isHandlerSupportedChain(token.chainId)) return true;
  if (token.address.toLowerCase() === ZERO_ADDRESS) return true;
  if (isBaseToken(token.chainId, token.address)) return true;
  return ['USDT', 'USDC', 'USD1'].includes(token.symbol.toUpperCase());
}

export function resolveHandlerTaxTargetToken(input: {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
}): Token | undefined {
  if (!isHandlerSupportedChain(input.chainId)) return undefined;
  if (input.tokenOut && !isHandlerTaxExcludedToken(input.tokenOut)) return input.tokenOut;
  if (input.tokenIn && !isHandlerTaxExcludedToken(input.tokenIn)) return input.tokenIn;
  return undefined;
}
