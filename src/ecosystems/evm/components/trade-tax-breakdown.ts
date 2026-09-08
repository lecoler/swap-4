import type { TokenTaxPillsView, TaxBreakdownView, AutomaticTaxSource } from '../../../shared/components/swap/tax-view';
import { validTaxBps, type TradeTaxEvidence } from '../domains/trading/tax-evidence';
import { resolveAccountTotalTaxBps, type DynamicSlippageResolutionView } from '../domains/quotes/dynamic-slippage';

export interface TokenGoPlusTaxView {
  buyTaxBps?: number;
  sellTaxBps?: number;
}

export type TransferTaxView =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; transferTaxBps: number }
  | { status: 'unavailable' }
  | { status: 'not-applicable' };

export function resolveTotalTaxBps(input: {
  baseEvidence?: TradeTaxEvidence;
  accountOutput?: DynamicSlippageResolutionView;
}): number | undefined {
  const state = input.accountOutput;
  if (state?.status === 'blocked') return state.dynamicDeductionBps;
  const snapshot = state?.status === 'ready' ? state.snapshot
    : state?.status === 'pending' || state?.status === 'unavailable' ? state.lastKnownGood : undefined;
  const accountTaxBps = resolveAccountTotalTaxBps(snapshot, input.baseEvidence);
  if (accountTaxBps !== undefined) return accountTaxBps;
  return input.baseEvidence?.source !== 'third-party' && validTaxBps(input.baseEvidence?.bps)
    ? input.baseEvidence.bps : undefined;
}

export function resolveAutomaticTaxSource(input: {
  autoActive?: boolean;
  legacyAvailable?: boolean;
  accountOutput?: DynamicSlippageResolutionView;
  simulatorAvailable?: boolean;
  internalAvailable?: boolean;
  baseEvidence?: TradeTaxEvidence;
}): AutomaticTaxSource {
  if (!input.autoActive) return 'manual';
  const accountOutput = input.accountOutput;
  const snapshot = accountOutput?.status === 'ready' ? accountOutput.snapshot
    : accountOutput?.status === 'pending' || accountOutput?.status === 'unavailable' ? accountOutput.lastKnownGood : undefined;
  const hasAccountSnapshot = resolveAccountTotalTaxBps(snapshot, input.baseEvidence) !== undefined;
  if (hasAccountSnapshot) return 'account-simulation';
  if (input.internalAvailable) return 'internal';
  if (input.simulatorAvailable) return 'path-simulation';
  if (input.legacyAvailable) return 'third-party';
  return 'failed';
}

function buildTokenTaxPills(
  goPlus: TokenGoPlusTaxView | undefined,
  transfer: TransferTaxView | undefined,
): TokenTaxPillsView {
  return {
    buyTaxBps: goPlus?.buyTaxBps,
    sellTaxBps: goPlus?.sellTaxBps,
    transferTaxBps: transfer?.status === 'ready' ? transfer.transferTaxBps : undefined,
    transferLoading: transfer?.status === 'loading',
    transferUnavailable: transfer?.status === 'unavailable',
  };
}

export function buildTaxBreakdownView(input: {
  totalTaxBps?: number;
  pathTaxBps?: number;
  additionalTokenTaxBps?: number;
  tokenInGoPlus?: TokenGoPlusTaxView;
  tokenOutGoPlus?: TokenGoPlusTaxView;
  tokenInTransfer?: TransferTaxView;
  tokenOutTransfer?: TransferTaxView;
}): TaxBreakdownView {
  return {
    totalTaxBps: input.totalTaxBps,
    pathTaxBps: input.pathTaxBps,
    additionalTokenTaxBps: input.additionalTokenTaxBps,
    tokenIn: buildTokenTaxPills(input.tokenInGoPlus, input.tokenInTransfer),
    tokenOut: buildTokenTaxPills(input.tokenOutGoPlus, input.tokenOutTransfer),
  };
}
