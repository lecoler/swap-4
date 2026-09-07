import type { TokenTaxPillsView, TaxBreakdownView, AutomaticTaxSource } from '../../../shared/components/swap/tax-view';
import { AUTO_SLIPPAGE_EXTRA_BPS } from '../domains/quotes/slippage-policy';
import type { DynamicSlippageResolutionView } from '../domains/quotes/dynamic-slippage';

export interface UnifiedTokenGoPlusTaxView {
  buyTaxBps?: number;
  sellTaxBps?: number;
}

export type UnifiedTransferTaxView =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; transferTaxBps: number }
  | { status: 'unavailable' }
  | { status: 'not-applicable' };

export function resolveUnifiedTotalTaxBps(
  evidenceSlippageBps: number | undefined,
): number | undefined {
  if (evidenceSlippageBps === undefined) return undefined;
  return Math.max(0, evidenceSlippageBps - AUTO_SLIPPAGE_EXTRA_BPS);
}

export function resolveUnifiedTaxEvidenceSlippageBps(input: {
  legacySlippageBps?: number;
  legacyAvailable?: boolean;
  accountOutput?: DynamicSlippageResolutionView;
}): number | undefined {
  const accountOutput = input.accountOutput;
  const accountSnapshot = accountOutput?.status === 'ready'
    ? accountOutput.snapshot
    : accountOutput?.status === 'pending' || accountOutput?.status === 'unavailable'
      ? accountOutput.lastKnownGood
      : undefined;
  if (accountSnapshot) return accountSnapshot.accountAutoSlippageBps;
  return input.legacyAvailable ? input.legacySlippageBps : undefined;
}

export function resolveAutomaticTaxSource(input: {
  autoActive?: boolean;
  legacyAvailable?: boolean;
  accountOutput?: DynamicSlippageResolutionView;
  simulatorAvailable?: boolean;
}): AutomaticTaxSource {
  if (!input.autoActive) return 'manual';
  const accountOutput = input.accountOutput;
  const hasAccountSnapshot = accountOutput?.status === 'ready'
    || ((accountOutput?.status === 'pending' || accountOutput?.status === 'unavailable')
      && Boolean(accountOutput.lastKnownGood));
  if (hasAccountSnapshot) return 'account-simulation';
  if (input.simulatorAvailable) return 'path-simulation';
  if (input.legacyAvailable) return 'third-party';
  return 'failed';
}

function buildTokenTaxPills(
  goPlus: UnifiedTokenGoPlusTaxView | undefined,
  transfer: UnifiedTransferTaxView | undefined,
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
  taxEvidenceSlippageBps?: number;
  pathTaxBps?: number;
  additionalTokenTaxBps?: number;
  tokenInGoPlus?: UnifiedTokenGoPlusTaxView;
  tokenOutGoPlus?: UnifiedTokenGoPlusTaxView;
  tokenInTransfer?: UnifiedTransferTaxView;
  tokenOutTransfer?: UnifiedTransferTaxView;
}): TaxBreakdownView {
  return {
    totalTaxBps: resolveUnifiedTotalTaxBps(input.taxEvidenceSlippageBps),
    pathTaxBps: input.pathTaxBps,
    additionalTokenTaxBps: input.additionalTokenTaxBps,
    tokenIn: buildTokenTaxPills(input.tokenInGoPlus, input.tokenInTransfer),
    tokenOut: buildTokenTaxPills(input.tokenOutGoPlus, input.tokenOutTransfer),
  };
}
