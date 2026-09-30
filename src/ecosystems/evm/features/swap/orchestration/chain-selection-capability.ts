import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type {
  AggregateReadItem,
  AggregateReadResult,
  executeAggregateReadPlan,
} from '../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../domains/trading/types';
import type { SwapMode } from './local-selection';

export interface ChainPoolSelectionPlan {
  readonly items: readonly AggregateReadItem<unknown>[];
  readonly defaultPoolKinds: Record<string, HandlerPoolKind>;
  readonly detectTokens: readonly `0x${string}`[];
  readonly detectItemId?: string;
}

export interface ChainPoolSelectionOutcome {
  readonly poolKinds: Record<string, HandlerPoolKind>;
  readonly warning?: string;
  readonly mode?: SwapMode;
  readonly executionReady?: boolean;
  readonly recipientPolicy?: 'custom' | 'payer';
}

export interface EvmChainSelectionCapability {
  readonly failurePolicy?: 'fallback' | 'block';
  buildPoolSelectionPlan(input: {
    chainId: number;
    tokens: readonly Token[];
    skipPoolDetection: boolean;
  }): ChainPoolSelectionPlan;
  resolvePoolSelection(input: {
    chainId: number;
    tokens: readonly Token[];
    plan: ChainPoolSelectionPlan;
    result: AggregateReadResult;
    execute: typeof executeAggregateReadPlan;
  }): Promise<ChainPoolSelectionOutcome>;
}
