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
  /** 仅在组合结果具备可执行级新鲜证据且买入税有效时提供。 */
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
  };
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
  const trustedEvidenceFresh = [input.tokenInTax, input.tokenOutTax].every(
    (result) => result.readiness !== 'trusted-exact' || result.freshness === 'fresh',
  );
  const buyTaxBps = addTaxBps(input.tokenInTax.sellTaxBps, input.tokenOutTax.buyTaxBps);
  const trustedBuyTaxBps = status === 'success'
    && freshness === 'fresh'
    && readiness === 'trusted-exact'
    && trustedEvidenceFresh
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
