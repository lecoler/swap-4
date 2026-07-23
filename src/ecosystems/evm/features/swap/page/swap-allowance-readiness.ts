import { ZERO_ADDRESS } from '../../../config/chains';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { RouteFiOnchainRawQuote } from '../../../domains/routefi/onchain/types';
import type { Address, Token } from '../../../domains/routefi/types';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';

function isAddress(value: string): value is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

function quoteAllowanceSpender(quote: QuoteResult): Address | undefined {
  if (quote.sourceId === 'routefi') {
    const raw = quote.raw as Partial<RouteFiOnchainRawQuote> | undefined;
    const spender = raw?.config?.enabled ? raw.config.contracts.swapExecutor : undefined;
    return spender && isAddress(spender) ? spender : undefined;
  }

  const raw = quote.raw as { contracts?: { contract?: unknown } } | undefined;
  const spender = raw?.contracts?.contract;
  return typeof spender === 'string' && isAddress(spender) ? spender : undefined;
}

interface RouteFiAllowancePreloadContext {
  activeSwapMode: SwapMode;
  owner?: Address;
  token?: Token;
  routeFiEnabled: boolean;
  selectionPoolTypeKey: string;
  selectionPoolKindReadyKey: string;
}

export function shouldPreloadRouteFiAllowance(
  input: RouteFiAllowancePreloadContext,
): input is RouteFiAllowancePreloadContext & { owner: Address; token: Token } {
  return Boolean(
    input.owner
    && input.token
    && input.token.address.toLowerCase() !== ZERO_ADDRESS
    && input.activeSwapMode === 'routefi'
    && input.routeFiEnabled
    && input.selectionPoolKindReadyKey === input.selectionPoolTypeKey,
  );
}

export function buildSwapAllowanceReadinessKey(input: {
  chainId: number;
  owner?: Address;
  token?: Token;
  quote?: QuoteResult;
}): string {
  if (!input.owner || !input.token || !input.quote) return '';
  if (input.token.address.toLowerCase() === ZERO_ADDRESS) {
    return [input.chainId, input.owner.toLowerCase(), ZERO_ADDRESS, 'native'].join(':');
  }
  const spender = quoteAllowanceSpender(input.quote);
  if (!spender) return '';
  return [
    input.chainId,
    input.owner.toLowerCase(),
    input.token.address.toLowerCase(),
    spender.toLowerCase(),
  ].join(':');
}

export function resolveSwapAllowanceReadinessKey(input: {
  chainId: number;
  owner?: Address;
  token?: Token;
  quote?: QuoteResult;
  previousReadyKey: string;
}): string {
  const quoteKey = buildSwapAllowanceReadinessKey(input);
  if (quoteKey) return quoteKey;
  if (!input.owner || !input.token) return '';
  const contextPrefix = [
    input.chainId,
    input.owner.toLowerCase(),
    input.token.address.toLowerCase(),
  ].join(':');
  return input.previousReadyKey.startsWith(`${contextPrefix}:`)
    ? input.previousReadyKey
    : '';
}
