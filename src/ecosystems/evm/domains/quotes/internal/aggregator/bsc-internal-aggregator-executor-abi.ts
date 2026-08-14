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

export const BSC_INTERNAL_AGGREGATOR_EXECUTOR_ABI = [{
  type: 'function',
  name: 'swapExactInputWithRoute',
  stateMutability: 'payable',
  inputs: [
    { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
    { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
    { name: 'userMinOut', type: 'uint256' },
    { name: 'recipient', type: 'address' },
    { name: 'deadline', type: 'uint256' },
  ],
  outputs: [{ name: 'amountOut', type: 'uint256' }],
}] as const;
