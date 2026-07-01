import { isCommonToken } from '../../../domains/tokens/common-tokens';
import {
  combinePairTax,
  commonTokenTaxResult,
  isHandlerTaxExcludedToken,
  type HandlerTaxResult,
} from '../../../domains/handler/handler-tax-rules';
import { simulateHandlerTokenTaxes } from '../../../domains/handler/handler-tax';
import type { Address, Token } from '../../../domains/routefi/types';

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
  buyExpectedOutByToken?: Record<string, bigint>;
  chainId: number;
  selectionTaxExpectedOutKey: string;
  selectionTaxExpectedOutReadyKey: string;
  tokenIn: Token;
  tokenOut: Token;
}

export async function loadRouteFiPairHandlerTax(input: RouteFiPairHandlerTaxInput): Promise<HandlerTaxResult | undefined> {
  const targetTokens = uniqueRouteFiHandlerTaxTokens([input.tokenIn, input.tokenOut]);
  const taxExpectedOutReady = input.selectionTaxExpectedOutReadyKey === input.selectionTaxExpectedOutKey;
  if (targetTokens.length && !taxExpectedOutReady) return undefined;
  const targetTokensWithExpectedOut = taxExpectedOutReady
    ? targetTokens.filter((token) => (input.buyExpectedOutByToken?.[token.address.toLowerCase()] ?? 0n) > 0n)
    : targetTokens;

  const batchTaxPromise = targetTokensWithExpectedOut.length
    ? simulateHandlerTokenTaxes({
        chainId: input.chainId,
        tokenIn: input.tokenIn,
        tokenOut: input.tokenOut,
        targetTokens: targetTokensWithExpectedOut,
        account: input.account,
        buyExpectedOutByToken: taxExpectedOutReady ? input.buyExpectedOutByToken : undefined,
      })
    : Promise.resolve<Record<string, HandlerTaxResult>>({});

  const [tokenInTax, tokenOutTax] = await Promise.all([
    resolveTokenTaxResult(input.tokenIn, batchTaxPromise),
    resolveTokenTaxResult(input.tokenOut, batchTaxPromise),
  ]);
  return combinePairTax({ tokenInTax, tokenOutTax });
}
