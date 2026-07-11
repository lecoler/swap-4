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
}

export async function loadRouteFiPairHandlerTax(input: RouteFiPairHandlerTaxInput): Promise<HandlerTaxResult | undefined> {
  const targetTokens = uniqueRouteFiHandlerTaxTokens([input.tokenIn, input.tokenOut]);
  const taxRoutesReady = input.selectionTaxRoutesReadyKey === input.selectionTaxRoutesKey;
  if (targetTokens.length && !taxRoutesReady) return undefined;

  const batchTaxPromise = targetTokens.length
    ? simulateHandlerTokenTaxes({
        chainId: input.chainId,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        targetTokens,
        account: input.account,
        preparedRoutesByToken: taxRoutesReady ? input.preparedRoutesByToken : undefined,
      })
    : Promise.resolve<Record<string, HandlerTaxResult>>({});

  const [tokenInTax, tokenOutTax] = await Promise.all([
    resolveTokenTaxResult(input.tokenIn, batchTaxPromise),
    resolveTokenTaxResult(input.tokenOut, batchTaxPromise),
  ]);
  return combinePairTax({ tokenInTax, tokenOutTax });
}
