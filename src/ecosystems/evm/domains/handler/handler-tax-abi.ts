import { HANDLER_ROUTEFI_CONTRACTS_COMPONENTS } from './handler-routefi-abi';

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

const TAX_REQUEST_COMPONENTS = [
  { components: QUOTE_PARAMS_COMPONENTS, name: 'buyParams', type: 'tuple' },
  { components: QUOTE_PARAMS_COMPONENTS, name: 'sellParams', type: 'tuple' },
  { name: 'buyMinOut', type: 'uint256' },
  { name: 'sellMinOut', type: 'uint256' },
  { name: 'transferBps', type: 'uint256' },
  { name: 'transferProbe', type: 'address' },
  { name: 'flags', type: 'uint8' },
  { name: 'deadline', type: 'uint256' },
] as const;

export const handlerTaxAbi = [
  {
    inputs: [
      {
        components: HANDLER_ROUTEFI_CONTRACTS_COMPONENTS,
        name: 'routeFi',
        type: 'tuple',
      },
      {
        components: TAX_REQUEST_COMPONENTS,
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
        name: 'routeFi',
        type: 'tuple',
      },
      {
        components: [
          { components: TAX_REQUEST_COMPONENTS, name: 'base', type: 'tuple' },
          { components: ROUTE_COMPONENTS, name: 'buyRoute', type: 'tuple' },
          { components: ROUTE_COMPONENTS, name: 'sellRoute', type: 'tuple' },
          { name: 'buyExpectedOut', type: 'uint256' },
        ],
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
      { name: 'statusBits', type: 'uint8' },
      { name: 'failedStage', type: 'uint8' },
      { name: 'expectedBuyOut', type: 'uint256' },
      { name: 'actualBuyOut', type: 'uint256' },
      { name: 'expectedSellOut', type: 'uint256' },
      { name: 'actualSellOut', type: 'uint256' },
      { name: 'transferSent', type: 'uint256' },
      { name: 'transferReceived', type: 'uint256' },
    ],
    name: 'TaxSimulationResult',
    type: 'error',
  },
] as const;
