const UNIFIED_V7_ROUTE_LEG_COMPONENTS = [
  { name: 'protocolType', type: 'uint8' },
  { name: 'venueKey', type: 'bytes32' },
  { name: 'adapter', type: 'address' },
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'pool', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'adapterData', type: 'bytes' },
  { name: 'poolHops', type: 'uint8' },
] as const;

export const UNIFIED_V7_ROUTE_COMPONENTS = [
  { name: 'legs', type: 'tuple[]', components: UNIFIED_V7_ROUTE_LEG_COMPONENTS },
  { name: 'poolHopCount', type: 'uint8' },
  { name: 'routeHash', type: 'bytes32' },
] as const;

export const UNIFIED_V7_ROUTE_PARAMETER = {
  name: 'route',
  type: 'tuple',
  components: UNIFIED_V7_ROUTE_COMPONENTS,
} as const;

export const UNIFIED_V7_EXECUTION_PLAN_COMPONENTS = [
  { name: 'mainRoute', type: 'tuple', components: UNIFIED_V7_ROUTE_COMPONENTS },
  { name: 'feeRoute', type: 'tuple', components: UNIFIED_V7_ROUTE_COMPONENTS },
  { name: 'feeAnchor', type: 'address' },
  { name: 'feeSettlement', type: 'address' },
  { name: 'sourceFeeAmount', type: 'uint256' },
  { name: 'expectedUserAmountOut', type: 'uint256' },
  { name: 'userAmountOutMin', type: 'uint256' },
  { name: 'expectedSettledFee', type: 'uint256' },
  { name: 'feeAmountOutMin', type: 'uint256' },
  { name: 'behaviorFlags', type: 'uint256' },
  { name: 'planHash', type: 'bytes32' },
] as const;

export const UNIFIED_V7_EXECUTION_PLAN_PARAMETER = {
  name: 'plan',
  type: 'tuple',
  components: UNIFIED_V7_EXECUTION_PLAN_COMPONENTS,
} as const;

export const UNIFIED_V7_EXACT_OUTPUT_PLAN_COMPONENTS = [
  {
    name: 'executionPlan',
    type: 'tuple',
    components: UNIFIED_V7_EXECUTION_PLAN_COMPONENTS,
  },
  { name: 'requiredAmountIn', type: 'uint256' },
  { name: 'maxAmountIn', type: 'uint256' },
  { name: 'planHash', type: 'bytes32' },
] as const;

export const UNIFIED_V7_EXACT_OUTPUT_PLAN_PARAMETER = {
  name: 'plan',
  type: 'tuple',
  components: UNIFIED_V7_EXACT_OUTPUT_PLAN_COMPONENTS,
} as const;

export const UNIFIED_V7_EXACT_INPUT_REQUEST_COMPONENTS = [
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'amountIn', type: 'uint256' },
  { name: 'slippageBps', type: 'uint16' },
] as const;

export const UNIFIED_V7_EXACT_OUTPUT_REQUEST_COMPONENTS = [
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'slippageBps', type: 'uint16' },
] as const;

export const UNIFIED_V7_CHILD_HINT_COMPONENTS = [
  { name: 'childToken', type: 'address' },
  { name: 'router', type: 'address' },
  { name: 'baseTokens', type: 'address[]' },
] as const;
