import { AUTO_SLIPPAGE_EXTRA_BPS } from '../domains/quotes/slippage-policy';
import type { DynamicSlippageResolutionView } from '../domains/quotes/dynamic-slippage';

export interface UnifiedTokenTaxPillsView {
  buyTaxBps?: number;
  sellTaxBps?: number;
  transferTaxBps?: number;
  transferLoading?: boolean;
  transferUnavailable?: boolean;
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

export type UnifiedAutomaticTaxSource =
  | 'account-simulation'
  | 'unified-simulator'
  | 'third-party'
  | 'failed'
  | 'manual';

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

export function resolveUnifiedAutomaticTaxSource(input: {
  autoActive?: boolean;
  legacyAvailable?: boolean;
  accountOutput?: DynamicSlippageResolutionView;
  simulatorAvailable?: boolean;
}): UnifiedAutomaticTaxSource {
  if (!input.autoActive) return 'manual';
  const accountOutput = input.accountOutput;
  const hasAccountSnapshot = accountOutput?.status === 'ready'
    || ((accountOutput?.status === 'pending' || accountOutput?.status === 'unavailable')
      && Boolean(accountOutput.lastKnownGood));
  if (hasAccountSnapshot) return 'account-simulation';
  if (input.simulatorAvailable) return 'unified-simulator';
  if (input.legacyAvailable) return 'third-party';
  return 'failed';
}

function buildTokenTaxPills(
  goPlus: UnifiedTokenGoPlusTaxView | undefined,
  transfer: UnifiedTransferTaxView | undefined,
): UnifiedTokenTaxPillsView {
  return {
    buyTaxBps: goPlus?.buyTaxBps,
    sellTaxBps: goPlus?.sellTaxBps,
    transferTaxBps: transfer?.status === 'ready' ? transfer.transferTaxBps : undefined,
    transferLoading: transfer?.status === 'loading',
    transferUnavailable: transfer?.status === 'unavailable',
  };
}

export function hasUnifiedTokenTaxPills(view: UnifiedTokenTaxPillsView): boolean {
  return view.buyTaxBps !== undefined
    || view.sellTaxBps !== undefined
    || view.transferTaxBps !== undefined
    || Boolean(view.transferLoading);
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
