const QUOTE_PARAMS_COMPONENTS = [
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'feeMode', type: 'uint8' },
] as const;

const LEG_COMPONENTS = [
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

const ROUTE_COMPONENTS = [
  { name: 'legs', type: 'tuple[]', components: LEG_COMPONENTS },
  { name: 'poolHopCount', type: 'uint8' },
  { name: 'routeHash', type: 'bytes32' },
] as const;

const QUOTE_RESULT_COMPONENTS = [
  { name: 'ok', type: 'bool' },
  { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'amountOutMin', type: 'uint256' },
  { name: 'requiredAmountIn', type: 'uint256' },
  { name: 'maxAmountIn', type: 'uint256' },
  { name: 'feeAmount', type: 'uint256' },
  { name: 'feeToken', type: 'address' },
  { name: 'candidateCount', type: 'uint256' },
  { name: 'failedCandidateCount', type: 'uint256' },
  { name: 'reason', type: 'bytes32' },
] as const;

export const BSC_INTERNAL_AGGREGATOR_QUOTE_ABI = [
  {
    type: 'function',
    name: 'hashRoute',
    stateMutability: 'pure',
    inputs: [{ name: 'route', type: 'tuple', components: ROUTE_COMPONENTS }],
    outputs: [{ name: 'hash', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'quoteBestExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
  {
    type: 'function',
    name: 'quoteRouteExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
] as const;
