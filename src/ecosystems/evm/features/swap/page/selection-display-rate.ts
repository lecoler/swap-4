import { getChain } from '../../../config/chains';
import type { QuoteRequestContext, QuoteSide } from '../../../domains/quotes/quote-source';
import type { Address, Token } from '../../../domains/routefi/types';
import { resolveRouteFiQuoteFeeModePolicy } from '../core/quote-mode';
import type { QuoteRate } from '../quote/quote-estimate';
import {
  buildQuoteRateFromRouteFiRouteEntry,
  buildRouteFiRouteCacheContext,
  getRouteFiDisplayRateCacheEntry,
} from '../quote/routefi-route-cache';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';

interface SelectionDisplayRateContextInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  owner?: Address;
  quoteSide: QuoteSide;
  slippageBps: number;
  activeAmount?: string;
}

export interface SelectionDisplayRateInput extends SelectionDisplayRateContextInput {
  activeAmount: string;
}

function buildSelectionDisplayRateContext(
  input: SelectionDisplayRateContextInput,
): QuoteRequestContext | undefined {
  const feeModePolicy = resolveRouteFiQuoteFeeModePolicy(
    input.chainId,
    input.tokenIn.address,
    input.tokenOut.address,
    Boolean(input.tokenIn.v2Routing || input.tokenOut.v2Routing),
  );
  if (!feeModePolicy.allowed) return undefined;
  return {
    chainId: input.chainId,
    inputToken: input.tokenIn,
    outputToken: input.tokenOut,
    payAmount: input.quoteSide === 'exactIn' ? (input.activeAmount ?? '') : '',
    receiveAmount: input.quoteSide === 'exactOut' ? (input.activeAmount ?? '') : '',
    quoteSide: input.quoteSide,
    slippageBps: input.slippageBps,
    feeMode: feeModePolicy.feeMode,
    feeConfigVersion: getChain(input.chainId).feeConfigVersion,
    account: input.owner,
  };
}

async function loadSelectionDisplayRate(
  input: SelectionDisplayRateContextInput,
): Promise<QuoteRate | undefined> {
  if (isUnifiedSwapRuntime(input.chainId)) {
    const [{ getUnifiedRate }, { BSC_UNIFIED_V7_PROFILE }] = await Promise.all([
      import('../../../domains/unified/core/rate-cache'),
      import('../../../domains/unified/chains/bsc/profile'),
    ]);
    return getUnifiedRate({
      chainId: 56,
      protocolVersion: BSC_UNIFIED_V7_PROFILE.protocolVersion,
      profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
      tokenIn: input.tokenIn.address,
      tokenOut: input.tokenOut.address,
      quoteSide: input.quoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
    });
  }
  const context = buildSelectionDisplayRateContext(input);
  if (!context) return undefined;
  const entry = await getRouteFiDisplayRateCacheEntry(buildRouteFiRouteCacheContext(context));
  return entry ? buildQuoteRateFromRouteFiRouteEntry(entry) : undefined;
}

export function loadPersistedRouteFiDisplayRateForSelection(
  input: SelectionDisplayRateContextInput,
): Promise<QuoteRate | undefined> {
  return loadSelectionDisplayRate(input);
}

export function loadRouteFiDisplayRateForSelection(
  input: SelectionDisplayRateInput,
): Promise<QuoteRate | undefined> {
  if (!input.activeAmount || Number(input.activeAmount) <= 0) return Promise.resolve(undefined);
  return loadSelectionDisplayRate(input);
}
