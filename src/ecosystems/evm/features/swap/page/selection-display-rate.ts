import { getChain } from '../../../config/chains';
import type { QuoteRequestContext, QuoteSide } from '../../../domains/quotes/quote-source';
import type { Address, Token } from '../../../domains/trading/types';
import { resolveRouteFiQuoteFeeModePolicy } from '../core/quote-mode';
import type { QuoteRate } from '../../../domains/quotes/quote-estimate';
import {
  buildQuoteRateFromRouteFiRouteEntry,
  buildRouteFiRouteCacheContext,
  getRouteFiDisplayRateCacheEntry,
} from '../../../domains/quotes/cache/routefi-route-cache';

interface SelectionDisplayRateContextInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  owner?: Address;
  recipient?: Address;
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
