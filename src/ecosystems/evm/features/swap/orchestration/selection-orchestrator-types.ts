import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { TokenBalanceInfo } from '../../../domains/wallet/balances';
import type { TokenMetadataInfo } from '../../../domains/wallet/token-metadata-reader';
import type { SwapMode } from './local-selection';

export interface SelectionOrchestratorResult {
  mode: SwapMode;
  internalMatch?: InternalPoolMatch;
  poolKinds: Record<string, HandlerPoolKind>;
  balances: Record<string, TokenBalanceInfo>;
  metadata: Record<string, TokenMetadataInfo>;
  warning?: string;
  executionReady?: boolean;
  recipientPolicy?: 'custom' | 'payer';
}
