import { createContractErrorDecoder, type ContractErrorResolution } from '../trading/contract-error';
import { EXECUTOR_ABI } from './abi/SwapExecutor';
import { V2_ADAPTER_ABI } from './abi/UniswapV2Adapter';
import { V3_ADAPTER_ABI } from './abi/UniswapV3Adapter';
import { V4_ADAPTER_ABI } from './abi/UniswapV4Adapter';
import { FIXED_QUOTER_ABI } from './abi/FixedRouteQuoter';
import { PATH_QUOTER_ABI } from './abi/PathQuoter';
import { FAILED_LEG_ABI } from './failed-legs';

const decoder = createContractErrorDecoder({
  abi: [...EXECUTOR_ABI, ...V2_ADAPTER_ABI, ...V3_ADAPTER_ABI, ...V4_ADAPTER_ABI, ...FIXED_QUOTER_ABI, ...PATH_QUOTER_ABI, ...FAILED_LEG_ABI],
  codes: { SearchSessionChanged: 'SEARCH_SESSION_CHANGED', InsufficientOutput: 'INSUFFICIENT_OUTPUT', InputLimitExceeded: 'INPUT_LIMIT_EXCEEDED' },
  messages: {
    INPUT_LIMIT_EXCEEDED: 'The required input exceeds the maximum payment.',
  },
  resolveDecoded: (name, args): ContractErrorResolution | undefined => name === 'LegExecutionFailed' || name === 'SwapLegFailed' ? decoder.resolve(args?.[4]) : undefined,
});
export const resolveAggregatorContractError = decoder.resolve;
