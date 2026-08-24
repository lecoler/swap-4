import { AUTO_SLIPPAGE_EXTRA_BPS } from '../domains/quotes/slippage-policy';
import type { DynamicSlippageResolutionView } from '../domains/quotes/dynamic-slippage';

export interface UnifiedTokenTaxPillsView {
  buyTaxBps?: number;
  sellTaxBps?: number;
  transferTaxBps?: number;
  transferNotApplicable?: boolean;
  transferLoading?: boolean;
}

export interface UnifiedTaxBreakdownView {
  totalTaxBps?: number;
  pathTaxBps?: number;
  additionalTokenTaxBps?: number;
  tokenIn: UnifiedTokenTaxPillsView;
  tokenOut: UnifiedTokenTaxPillsView;
}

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
  automaticSlippageBps: number | undefined,
): number | undefined {
  if (automaticSlippageBps === undefined) return undefined;
  return Math.max(0, automaticSlippageBps - AUTO_SLIPPAGE_EXTRA_BPS);
}

export function resolveUnifiedAutomaticSlippageBps(input: {
  slippageBps: number;
  autoActive?: boolean;
  legacyAvailable?: boolean;
  accountOutput?: DynamicSlippageResolutionView;
}): number | undefined {
  if (!input.autoActive) return undefined;
  const accountOutput = input.accountOutput;
  const hasAccountSnapshot = accountOutput?.status === 'ready'
    || ((accountOutput?.status === 'pending' || accountOutput?.status === 'unavailable')
      && Boolean(accountOutput.lastKnownGood));
  return input.legacyAvailable || hasAccountSnapshot ? input.slippageBps : undefined;
}

function buildTokenTaxPills(
  goPlus: UnifiedTokenGoPlusTaxView | undefined,
  transfer: UnifiedTransferTaxView | undefined,
): UnifiedTokenTaxPillsView {
  return {
    buyTaxBps: goPlus?.buyTaxBps,
    sellTaxBps: goPlus?.sellTaxBps,
    transferTaxBps: transfer?.status === 'ready' ? transfer.transferTaxBps : undefined,
    transferNotApplicable: transfer?.status === 'not-applicable',
    transferLoading: transfer?.status === 'loading',
  };
}

export function buildUnifiedTaxBreakdownView(input: {
  automaticSlippageBps?: number;
  pathTaxBps?: number;
  additionalTokenTaxBps?: number;
  tokenInGoPlus?: UnifiedTokenGoPlusTaxView;
  tokenOutGoPlus?: UnifiedTokenGoPlusTaxView;
  tokenInTransfer?: UnifiedTransferTaxView;
  tokenOutTransfer?: UnifiedTransferTaxView;
}): UnifiedTaxBreakdownView {
  return {
    totalTaxBps: resolveUnifiedTotalTaxBps(input.automaticSlippageBps),
    pathTaxBps: input.pathTaxBps,
    additionalTokenTaxBps: input.additionalTokenTaxBps,
    tokenIn: buildTokenTaxPills(input.tokenInGoPlus, input.tokenInTransfer),
    tokenOut: buildTokenTaxPills(input.tokenOutGoPlus, input.tokenOutTransfer),
  };
}
