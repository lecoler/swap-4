import { ZERO_ADDRESS } from '../../../config/chains';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { RouteFiOnchainRawQuote } from '../../../domains/routefi/onchain/types';
import type { Address, Token } from '../../../domains/routefi/types';
import type { SwapAllowanceContext } from '../../../domains/wallet/swap-allowance-snapshot';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import { isStandardOnchainSwapMode } from '../orchestration/local-selection';

function isAddress(value: string): value is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

export function quoteAllowanceSpender(quote: QuoteResult): Address | undefined {
  if (quote.sourceId === 'unified-v7' && isUnifiedV7RawQuote(quote.raw)) {
    return quote.raw.approvalSpender;
  }
  if (quote.sourceId === 'routefi') {
    const raw = quote.raw as Partial<RouteFiOnchainRawQuote> | undefined;
    const spender = raw?.config?.enabled ? raw.config.contracts.swapExecutor : undefined;
    return spender && isAddress(spender) ? spender : undefined;
  }

  const raw = quote.raw as {
    approvalSpender?: unknown;
    contracts?: { contract?: unknown };
  } | undefined;
  const spender = raw?.approvalSpender ?? raw?.contracts?.contract;
  return typeof spender === 'string' && isAddress(spender) ? spender : undefined;
}

export function resolveSwapAllowanceContext(input: {
  chainId: number;
  owner?: Address;
  token?: Token;
  quote?: QuoteResult;
}): SwapAllowanceContext | undefined {
  if (!input.owner || !input.token || !input.quote) return undefined;
  if (input.token.address.toLowerCase() === ZERO_ADDRESS) return undefined;
  const spender = quoteAllowanceSpender(input.quote);
  if (!spender) return undefined;
  return {
    chainId: input.chainId,
    account: input.owner,
    token: input.token.address,
    spender,
  };
}

interface OnchainAllowancePreloadContext {
  activeSwapMode: SwapMode;
  owner?: Address;
  token?: Token;
  onchainEnabled: boolean;
  unified?: boolean;
  selectionPoolTypeKey: string;
  selectionPoolKindReadyKey: string;
}

export function shouldPreloadOnchainAllowance(
  input: OnchainAllowancePreloadContext,
): input is OnchainAllowancePreloadContext & { owner: Address; token: Token } {
  return Boolean(
    input.owner
    && input.token
    && input.token.address.toLowerCase() !== ZERO_ADDRESS
    && input.onchainEnabled
    && (input.unified || (
      isStandardOnchainSwapMode(input.activeSwapMode)
      && input.selectionPoolKindReadyKey === input.selectionPoolTypeKey
    )),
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
  const context = resolveSwapAllowanceContext(input);
  if (!context) return '';
  return [
    context.chainId,
    context.account.toLowerCase(),
    context.token.toLowerCase(),
    context.spender.toLowerCase(),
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
