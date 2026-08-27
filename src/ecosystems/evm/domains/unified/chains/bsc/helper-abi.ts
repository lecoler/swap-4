import type { Abi } from 'viem';
import {
  UNIFIED_V7_EXECUTION_PLAN_PARAMETER,
  UNIFIED_V7_ROUTE_PARAMETER,
} from '../../versions/single-plan-v7/abi-components';

const hint = {
  type: 'tuple[]',
  name: 'fundingHints',
  components: [
    { type: 'address', name: 'childToken' },
    { type: 'address', name: 'router' },
    { type: 'address[]', name: 'baseTokens' },
  ],
} as const;

export const BSC_POOL_CLASSIFIER_V1_ABI = [{
  type: 'function',
  name: 'classifyTokens',
  stateMutability: 'view',
  inputs: [{ type: 'address[]', name: 'tokens' }],
  outputs: [{
    type: 'tuple[]',
    name: 'results',
    components: [
      { type: 'uint8', name: 'kind' },
      { type: 'address', name: 'quoteToken' },
      { type: 'uint8', name: 'marketState' },
      { type: 'uint256', name: 'diagnostics' },
    ],
  }],
}] as const satisfies Abi;

const priceRequests = {
  type: 'tuple[]',
  name: 'requests',
  components: [
    { type: 'uint8', name: 'kind' },
    { type: 'address', name: 'token' },
    { ...UNIFIED_V7_ROUTE_PARAMETER, name: 'cachedRoute' },
  ],
} as const;

const priceResults = {
  type: 'tuple[]',
  name: 'results',
  components: [
    { type: 'uint8', name: 'status' },
    { type: 'uint8', name: 'source' },
    { type: 'uint256', name: 'priceUsdMantissa' },
    { type: 'int32', name: 'priceUsdExponent10' },
    { type: 'bool', name: 'hasQuoteComparison' },
    { type: 'uint256', name: 'quoteSpotDeviationBps' },
    { type: 'uint8', name: 'routeOrigin' },
    { type: 'bool', name: 'hasDiscoveredPlan' },
    { type: 'bool', name: 'priceRouteReusable' },
    { ...UNIFIED_V7_EXECUTION_PLAN_PARAMETER, name: 'discoveredPlan' },
  ],
} as const;

export const BSC_TOKEN_PRICE_LENS_V1_ABI = [
  {
    type: 'function',
    name: 'getTokenPrices',
    stateMutability: 'nonpayable',
    inputs: [
      { type: 'address', name: 'quoteFacade' },
      priceRequests,
    ],
    outputs: [priceResults],
  },
  {
    type: 'function',
    name: 'getPairTokenPrices',
    stateMutability: 'nonpayable',
    inputs: [
      { type: 'address', name: 'quoteFacade' },
      priceRequests,
      { ...UNIFIED_V7_ROUTE_PARAMETER, name: 'pairRoute' },
    ],
    outputs: [priceResults, {
      type: 'tuple',
      name: 'reconciliation',
      components: [
        { type: 'bool', name: 'applied' },
        { type: 'uint8', name: 'anchorIndex' },
        { type: 'uint256', name: 'pairRateX18' },
      ],
    }],
  },
] as const satisfies Abi;

export const BSC_UNIFIED_TAX_SIMULATOR_V1_ABI = [
  {
    type: 'function',
    name: 'simulatePathTax',
    stateMutability: 'nonpayable',
    inputs: [{
      type: 'tuple',
      name: 'request',
      components: [
        { type: 'address', name: 'quoteFacade' },
        { type: 'address', name: 'executor' },
        { type: 'address', name: 'tokenIn' },
        { type: 'address', name: 'tokenOut' },
        { type: 'uint16', name: 'slippageBps' },
        { type: 'uint8', name: 'fundingMode' },
        { ...UNIFIED_V7_EXECUTION_PLAN_PARAMETER, name: 'fundingSeedPlan' },
        hint,
        { ...UNIFIED_V7_EXECUTION_PLAN_PARAMETER, name: 'pathSeedPlan' },
        { type: 'uint256', name: 'attemptGasLimit' },
      ],
    }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'simulateTransferTax',
    stateMutability: 'nonpayable',
    inputs: [{
      type: 'tuple',
      name: 'request',
      components: [
        { type: 'address', name: 'quoteFacade' },
        { type: 'address', name: 'executor' },
        { type: 'address', name: 'token' },
        { type: 'address', name: 'recipient' },
        { type: 'uint16', name: 'slippageBps' },
        { type: 'uint8', name: 'fundingMode' },
        { ...UNIFIED_V7_EXECUTION_PLAN_PARAMETER, name: 'fundingSeedPlan' },
        hint,
        { type: 'uint256', name: 'attemptGasLimit' },
      ],
    }],
    outputs: [],
  },
  {
    type: 'error',
    name: 'PathTaxSimulationResult',
    inputs: [
      { type: 'uint256', name: 'expectedUserAmountOut' },
      { type: 'uint256', name: 'actualUserAmountOut' },
      { type: 'uint256', name: 'uncoveredPathTaxBps' },
      { type: 'uint256', name: 'actualAmountInA' },
      { type: 'bytes32', name: 'fundingRouteHash' },
      { type: 'bytes32', name: 'pathRouteHash' },
    ],
  },
  {
    type: 'error',
    name: 'TransferTaxSimulationResult',
    inputs: [
      { type: 'uint256', name: 'transferSent' },
      { type: 'uint256', name: 'transferReceived' },
      { type: 'uint256', name: 'transferTaxBps' },
      { type: 'uint256', name: 'actualAmountInA' },
      { type: 'bytes32', name: 'fundingRouteHash' },
      { type: 'address', name: 'recipient' },
    ],
  },
  {
    type: 'error',
    name: 'SimulationUnavailable',
    inputs: [
      { type: 'uint8', name: 'stage' },
      { type: 'bytes4', name: 'failureSelector' },
      { type: 'bytes32', name: 'failureHash' },
    ],
  },
  {
    type: 'function',
    name: 'rescueNative',
    stateMutability: 'nonpayable',
    inputs: [
      { type: 'address', name: 'recipient' },
      { type: 'uint256', name: 'amount' },
    ],
    outputs: [],
  },
] as const satisfies Abi;
