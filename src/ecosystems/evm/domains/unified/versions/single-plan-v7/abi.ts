import type { Abi } from 'viem';
import quoteFacadeAbiJson from './abis/RouteFiBscSinglePlanQuoteFacadeV7.json';
import executorAbiJson from './abis/RouteFiBscSinglePlanExecutorV7.json';

export const UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI = quoteFacadeAbiJson as Abi;
export const UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI = executorAbiJson as Abi;
