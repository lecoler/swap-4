import type { DynamicSlippageSnapshotView } from '../quotes/dynamic-slippage';

export type TradeSimulationState<T extends DynamicSlippageSnapshotView> =
  | { status: 'idle' }
  | { status: 'simulating'; identity: string; startedAt: number; lastKnownGood?: T }
  | { status: 'ready'; snapshot: T }
  | { status: 'unavailable'; identity: string; retryAt: number; lastKnownGood?: T }
  | {
      status: 'blocked'; identity: string; reason: 'zero-output' | 'slippage-too-high';
      retryAt: number; dynamicDeductionBps?: number; accountAutoSlippageBps?: number;
    };

export type TradeSimulationResolution<T extends DynamicSlippageSnapshotView> =
  | { status: 'ineligible' }
  | { status: 'pending'; identity: string; lastKnownGood?: T }
  | { status: 'ready'; snapshot: T }
  | { status: 'unavailable'; identity: string; lastKnownGood?: T }
  | Extract<TradeSimulationState<T>, { status: 'blocked' }>;

export type TradeSimulationOutcome<T extends DynamicSlippageSnapshotView> =
  Extract<TradeSimulationState<T>, { status: 'ready' | 'unavailable' | 'blocked' }>;
