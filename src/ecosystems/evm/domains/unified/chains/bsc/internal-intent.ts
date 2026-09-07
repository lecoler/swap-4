import type { BscInternalAggregatorIntent } from '../../../quotes/internal/aggregator/bsc-internal-aggregator-types';
import type { Address } from '../../../trading/types';
import { BSC_UNIFIED_V7_PROFILE, resolveBscUnifiedV7DeploymentLane } from './profile';

/**
 * FourMeme 受限代币卖出时必须授权官方 TokenManager；其他 BSC Unified
 * ERC20 输入仍授权当前 Executor。该例外只影响 spender，不改变报价和交易目标。
 */
export function resolveBscUnifiedV7ApprovalSpender(input: {
  kind: BscInternalAggregatorIntent['kind'];
  direction: BscInternalAggregatorIntent['direction'];
  configuredSpender: Address;
  executor: Address;
}): Address {
  return input.kind === 'fourmeme' && input.direction === 'sell'
    ? input.configuredSpender
    : input.executor;
}

export function bindBscUnifiedV7InternalIntent(
  intent: BscInternalAggregatorIntent,
  quoteSide: 'exactIn' | 'exactOut' = intent.quoteSide,
): BscInternalAggregatorIntent {
  const lane = resolveBscUnifiedV7DeploymentLane('internal', quoteSide);
  return {
    ...intent,
    quoteEngineAddress: lane.quoteFacade,
    swapExecutorAddress: lane.executor,
    approvalSpenderAddress: resolveBscUnifiedV7ApprovalSpender({
      kind: intent.kind,
      direction: intent.direction,
      configuredSpender: intent.approvalSpenderAddress,
      executor: lane.executor,
    }),
    adapterAddress: BSC_UNIFIED_V7_PROFILE.internalAdapter,
    configVersion: [
      BSC_UNIFIED_V7_PROFILE.profileRevision,
      BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
      lane.id,
    ].join(':'),
  };
}
