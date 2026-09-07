import { MAX_SLIPPAGE_BPS } from '../../../../shared/settings/slippage';

const BPS_DENOMINATOR = 10_000n;

export interface DynamicSlippageSnapshotView {
  identity: string;
  dynamicDeductionBps?: number;
  marketBufferBps: number;
  accountAutoSlippageBps: number;
}

export type DynamicSlippageResolutionView =
  | { status: 'ineligible' }
  | { status: 'pending'; identity: string; lastKnownGood?: DynamicSlippageSnapshotView }
  | { status: 'waiting-allowance'; identity: string }
  | { status: 'ready'; snapshot: DynamicSlippageSnapshotView }
  | {
      status: 'unavailable';
      identity: string;
      lastKnownGood?: DynamicSlippageSnapshotView;
    }
  | {
      status: 'blocked';
      identity: string;
      reason: 'zero-output' | 'slippage-too-high';
      retryAt: number;
      dynamicDeductionBps?: number;
      accountAutoSlippageBps?: number;
    };

export interface DynamicAutoSlippageResult {
  dynamicDeductionBps: number;
  accountAutoSlippageBps: number;
  exceedsMaximum: boolean;
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function computeDynamicAutoSlippage(input: {
  quotedAmountOut: bigint;
  simulatedAmountOut: bigint;
  marketBufferBps: number;
  maxSlippageBps?: number;
}): DynamicAutoSlippageResult {
  if (input.quotedAmountOut <= 0n) throw new Error('DYNAMIC_SLIPPAGE_QUOTE_INVALID');
  if (input.simulatedAmountOut <= 0n) throw new Error('DYNAMIC_SLIPPAGE_ZERO_OUTPUT');
  const deduction = input.simulatedAmountOut >= input.quotedAmountOut
    ? 0n
    : ceilDiv(
        (input.quotedAmountOut - input.simulatedAmountOut) * BPS_DENOMINATOR,
        input.quotedAmountOut,
      );
  const dynamicDeductionBps = Number(deduction);
  const accountAutoSlippageBps = dynamicDeductionBps + input.marketBufferBps;
  return {
    dynamicDeductionBps,
    accountAutoSlippageBps,
    exceedsMaximum: accountAutoSlippageBps > (input.maxSlippageBps ?? MAX_SLIPPAGE_BPS),
  };
}

export function dynamicSlippageSnapshot(
  resolution: DynamicSlippageResolutionView,
): DynamicSlippageSnapshotView | undefined {
  if (resolution.status === 'ready') return resolution.snapshot;
  if (resolution.status === 'pending' || resolution.status === 'unavailable') {
    return resolution.lastKnownGood;
  }
  return undefined;
}
