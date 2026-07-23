export const HANDLER_ROUTEFI_CONTRACTS_COMPONENTS = [
  { internalType: 'address', name: 'quoteEngine', type: 'address' },
  { internalType: 'address', name: 'swapExecutor', type: 'address' },
] as const;

export const HANDLER_QUOTE_PARAMS_COMPONENTS = [
  { internalType: 'address', name: 'tokenIn', type: 'address' },
  { internalType: 'address', name: 'tokenOut', type: 'address' },
  { internalType: 'uint256', name: 'amountIn', type: 'uint256' },
  { internalType: 'uint256', name: 'amountOut', type: 'uint256' },
  { internalType: 'uint8', name: 'feeMode', type: 'uint8' },
] as const;

export const HANDLER_ROUTE_LEG_COMPONENTS = [
  { internalType: 'uint8', name: 'protocolType', type: 'uint8' },
  { internalType: 'bytes32', name: 'venueKey', type: 'bytes32' },
  { internalType: 'address', name: 'adapter', type: 'address' },
  { internalType: 'address', name: 'tokenIn', type: 'address' },
  { internalType: 'address', name: 'tokenOut', type: 'address' },
  { internalType: 'address', name: 'pool', type: 'address' },
  { internalType: 'uint24', name: 'fee', type: 'uint24' },
  { internalType: 'bytes', name: 'adapterData', type: 'bytes' },
  { internalType: 'uint8', name: 'poolHops', type: 'uint8' },
] as const;

export const HANDLER_ROUTE_COMPONENTS = [
  {
    internalType: 'struct Handler.Leg[]',
    name: 'legs',
    type: 'tuple[]',
    components: HANDLER_ROUTE_LEG_COMPONENTS,
  },
  { internalType: 'uint8', name: 'poolHopCount', type: 'uint8' },
  { internalType: 'bytes32', name: 'routeHash', type: 'bytes32' },
] as const;
