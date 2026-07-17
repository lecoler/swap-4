import { HANDLER_ROUTEFI_CONTRACTS_COMPONENTS } from './handler-routefi-abi';

const QUOTE_PARAMS_COMPONENTS = [
  { internalType: 'address', name: 'tokenIn', type: 'address' },
  { internalType: 'address', name: 'tokenOut', type: 'address' },
  { internalType: 'uint256', name: 'amountIn', type: 'uint256' },
  { internalType: 'uint256', name: 'amountOut', type: 'uint256' },
  { internalType: 'uint8', name: 'feeMode', type: 'uint8' },
] as const;

const LEG_COMPONENTS = [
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

const ROUTE_COMPONENTS = [
  { internalType: 'struct Handler.Leg[]', name: 'legs', type: 'tuple[]', components: LEG_COMPONENTS },
  { internalType: 'uint8', name: 'poolHopCount', type: 'uint8' },
  { internalType: 'bytes32', name: 'routeHash', type: 'bytes32' },
] as const;

const TAX_REQUEST_COMPONENTS = [
  { components: QUOTE_PARAMS_COMPONENTS, internalType: 'struct Handler.QuoteParams', name: 'buyParams', type: 'tuple' },
  { components: QUOTE_PARAMS_COMPONENTS, internalType: 'struct Handler.QuoteParams', name: 'sellParams', type: 'tuple' },
  { internalType: 'uint256', name: 'buyMinOut', type: 'uint256' },
  { internalType: 'uint256', name: 'sellMinOut', type: 'uint256' },
  { internalType: 'uint256', name: 'transferBps', type: 'uint256' },
  { internalType: 'address', name: 'transferProbe', type: 'address' },
  { internalType: 'uint8', name: 'flags', type: 'uint8' },
  { internalType: 'uint256', name: 'deadline', type: 'uint256' },
] as const;

export const handlerTaxAbi = [
  {
    inputs: [
      {
        components: HANDLER_ROUTEFI_CONTRACTS_COMPONENTS,
        internalType: 'struct Handler.RouteFiContracts',
        name: 'routeFi',
        type: 'tuple',
      },
      {
        components: TAX_REQUEST_COMPONENTS,
        internalType: 'struct Handler.TaxSimulationRequest',
        name: 'request',
        type: 'tuple',
      },
    ],
    name: 'simulateTokenTaxes',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      {
        components: HANDLER_ROUTEFI_CONTRACTS_COMPONENTS,
        internalType: 'struct Handler.RouteFiContracts',
        name: 'routeFi',
        type: 'tuple',
      },
      {
        components: [
          { components: TAX_REQUEST_COMPONENTS, internalType: 'struct Handler.TaxSimulationRequest', name: 'base', type: 'tuple' },
          { components: ROUTE_COMPONENTS, internalType: 'struct Handler.Route', name: 'buyRoute', type: 'tuple' },
          { components: ROUTE_COMPONENTS, internalType: 'struct Handler.Route', name: 'sellRoute', type: 'tuple' },
          { internalType: 'uint256', name: 'buyExpectedOut', type: 'uint256' },
        ],
        internalType: 'struct Handler.RoutedTaxSimulationRequest',
        name: 'request',
        type: 'tuple',
      },
    ],
    name: 'simulateTokenTaxesWithRoutes',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'uint8', name: 'statusBits', type: 'uint8' },
      { internalType: 'uint8', name: 'failedStage', type: 'uint8' },
      { internalType: 'uint256', name: 'expectedBuyOut', type: 'uint256' },
      { internalType: 'uint256', name: 'actualBuyOut', type: 'uint256' },
      { internalType: 'uint256', name: 'expectedSellOut', type: 'uint256' },
      { internalType: 'uint256', name: 'actualSellOut', type: 'uint256' },
      { internalType: 'uint256', name: 'transferSent', type: 'uint256' },
      { internalType: 'uint256', name: 'transferReceived', type: 'uint256' },
    ],
    name: 'TaxSimulationResult',
    type: 'error',
  },
] as const;
