import { ZERO_ADDRESS } from '../../../config/chains';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';

export function buildKnownHandlerPoolKinds(
  tokens: Array<Token | undefined>,
  result: QuoteResult | undefined,
  prewarmedPoolKinds?: Record<string, HandlerPoolKind>,
  fillMissingRouteFi = false,
): Record<string, HandlerPoolKind> | undefined {
  const output: Record<string, HandlerPoolKind> = {};
  for (const [address, kind] of Object.entries(prewarmedPoolKinds ?? {})) {
    output[address.toLowerCase()] = kind;
  }
  if (result || fillMissingRouteFi) {
    for (const token of tokens) {
      if (!token) continue;
      const address = token.address.toLowerCase();
      output[address] = output[address] ?? 'routefi';
    }
  }
  if (result?.internalDetails?.availableTokenAddress) {
    // source 已确认后才把主内盘 token 标记为内盘；source 未确认时仍交给 Handler 检测，避免误判。
    output[result.internalDetails.availableTokenAddress.toLowerCase()] = result.internalDetails.kind;
  }
  return Object.keys(output).length ? output : undefined;
}

export function isPricePoolKindsReadyForSwap(input: {
  selectionPoolTypeKey: string;
  selectionPoolKindReadyKey: string;
  hasDisplayQuoteResult: boolean;
}): boolean {
  return !input.selectionPoolTypeKey || input.selectionPoolKindReadyKey === input.selectionPoolTypeKey || input.hasDisplayQuoteResult;
}

export function uniqueNonCommonHandlerTokens(tokens: Array<Token | undefined>): Token[] {
  const output: Token[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (!token || isCommonToken(token) || token.address.toLowerCase() === ZERO_ADDRESS) continue;
    const address = token.address.toLowerCase();
    if (seen.has(address)) continue;
    seen.add(address);
    output.push(token);
  }
  return output;
}

export function uniqueHandlerTaxTokens(tokens: Array<Token | undefined>): Token[] {
  return uniqueNonCommonHandlerTokens(tokens);
}
