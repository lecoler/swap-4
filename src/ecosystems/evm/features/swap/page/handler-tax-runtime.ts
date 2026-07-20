import { isCommonToken } from '../../../domains/tokens/common-tokens';
import {
  combinePairTax,
  commonTokenTaxResult,
  isHandlerTaxExcludedToken,
  type HandlerTaxResult,
} from '../../../domains/handler/handler-tax-rules';
import { simulateHandlerTokenTaxes } from '../../../domains/handler/handler-tax';
import type { Address, Token } from '../../../domains/routefi/types';
import type { HandlerPreparedTaxRoutes } from '../../../domains/handler/handler-types';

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

function uniqueRouteFiHandlerTaxTokens(tokens: Token[]): Token[] {
  const seen = new Set<string>();
  const result: Token[] = [];
  for (const token of tokens) {
    if (isCommonToken(token) || isHandlerTaxExcludedToken(token)) continue;
    const address = token.address.toLowerCase();
    if (seen.has(address)) continue;
    seen.add(address);
    result.push(token);
  }
  return result;
}

function resolveTokenTaxResult(
  token: Token,
  batchTaxPromise: Promise<Record<string, HandlerTaxResult>>,
): Promise<HandlerTaxResult> {
  const address = token.address.toLowerCase();
  if (isCommonToken(token)) return Promise.resolve(commonTokenTaxResult());
  if (isHandlerTaxExcludedToken(token)) return Promise.resolve(unavailableHandlerTaxResult());
  return batchTaxPromise.then((result) => result[address] ?? unavailableHandlerTaxResult());
}

export interface RouteFiPairHandlerTaxInput {
  account?: Address;
  preparedRoutesByToken?: Record<string, HandlerPreparedTaxRoutes>;
  chainId: number;
  selectionTaxRoutesKey: string;
  selectionTaxRoutesReadyKey: string;
  tokenIn: Token;
  tokenOut: Token;
  onRefresh?: (result: HandlerTaxResult) => void;
}

interface PairTaxRequestState {
  promise: Promise<HandlerTaxResult>;
  pending: boolean;
}

const pairTaxRequests = new Map<string, PairTaxRequestState>();

function registerPairTaxRequest(key: string, promise: Promise<HandlerTaxResult>): void {
  const state: PairTaxRequestState = { promise, pending: true };
  pairTaxRequests.set(key, state);
  void promise.then(
    () => {
      if (pairTaxRequests.get(key) === state) state.pending = false;
    },
    () => {
      if (pairTaxRequests.get(key) === state) state.pending = false;
    },
  );
}

export function waitForRouteFiPairHandlerTax(requestKey: string): Promise<HandlerTaxResult> | undefined {
  return pairTaxRequests.get(requestKey)?.promise;
}

export function waitForPendingRouteFiPairHandlerTax(requestKey: string): Promise<HandlerTaxResult> | undefined {
  const state = pairTaxRequests.get(requestKey);
  return state?.pending ? state.promise : undefined;
}

async function combineRouteFiPairTax(
  tokenIn: Token,
  tokenOut: Token,
  results: Record<string, HandlerTaxResult>,
): Promise<HandlerTaxResult> {
  const resolved = Promise.resolve(results);
  const [tokenInTax, tokenOutTax] = await Promise.all([
    resolveTokenTaxResult(tokenIn, resolved),
    resolveTokenTaxResult(tokenOut, resolved),
  ]);
  return combinePairTax({ tokenInTax, tokenOutTax });
}

export async function loadRouteFiPairHandlerTax(input: RouteFiPairHandlerTaxInput): Promise<HandlerTaxResult | undefined> {
  const requestKey = input.selectionTaxRoutesKey
    ? [
        input.chainId,
        input.account?.toLowerCase() ?? '',
        input.tokenIn.address.toLowerCase(),
        input.tokenOut.address.toLowerCase(),
        `routefi-init:${input.selectionTaxRoutesKey}`,
      ].join(':')
    : '';
  const targetTokens = uniqueRouteFiHandlerTaxTokens([input.tokenIn, input.tokenOut]);
  const taxRoutesReady = input.selectionTaxRoutesReadyKey === input.selectionTaxRoutesKey;
  if (targetTokens.length && !taxRoutesReady) return undefined;

  let refreshPairPromise: Promise<HandlerTaxResult> | undefined;
  const batchTaxPromise = targetTokens.length
    ? simulateHandlerTokenTaxes({
        chainId: input.chainId,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        targetTokens,
        account: input.account,
        preparedRoutesByToken: taxRoutesReady ? input.preparedRoutesByToken : undefined,
        onRefresh: input.onRefresh
          ? (results) => {
              void combineRouteFiPairTax(input.tokenIn, input.tokenOut, results).then(input.onRefresh);
            }
          : undefined,
        onRefreshPromise: (refreshPromise) => {
          refreshPairPromise = refreshPromise.then((results) => combineRouteFiPairTax(
            input.tokenIn,
            input.tokenOut,
            results,
          ));
          if (requestKey) registerPairTaxRequest(requestKey, refreshPairPromise);
        },
      })
    : Promise.resolve<Record<string, HandlerTaxResult>>({});

  const currentPairPromise = batchTaxPromise.then((results) => combineRouteFiPairTax(input.tokenIn, input.tokenOut, results));
  if (requestKey) registerPairTaxRequest(requestKey, currentPairPromise);
  const result = await currentPairPromise;
  input.onRefresh?.(result);
  if (refreshPairPromise) {
    if (requestKey) registerPairTaxRequest(requestKey, refreshPairPromise);
    return refreshPairPromise;
  }
  return result;
}
