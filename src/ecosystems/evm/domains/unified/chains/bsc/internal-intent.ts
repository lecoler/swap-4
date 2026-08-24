import type { BscInternalAggregatorIntent } from '../../../quotes/internal/aggregator/bsc-internal-aggregator-types';
import { BSC_UNIFIED_V7_PROFILE } from './profile';

/**
 * BSC Unified 复用既有内盘 venue/capability 描述构造显式路线，但报价、授权和执行
 * 身份必须全部绑定当前 V7 Profile，不能继承旧内盘聚合合约的地址。
 */
export function bindBscUnifiedV7InternalIntent(
  intent: BscInternalAggregatorIntent,
): BscInternalAggregatorIntent {
  return {
    ...intent,
    quoteEngineAddress: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    swapExecutorAddress: BSC_UNIFIED_V7_PROFILE.executor,
    approvalSpenderAddress: BSC_UNIFIED_V7_PROFILE.executor,
    adapterAddress: BSC_UNIFIED_V7_PROFILE.internalAdapter,
    configVersion: [
      BSC_UNIFIED_V7_PROFILE.profileRevision,
      BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
    ].join(':'),
  };
}
