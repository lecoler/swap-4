import { INTERNAL_POOL_CONTRACTS } from './internal-pool-contracts';

export const flapAbi = [
  {
    inputs: [
      {
        components: [
          { internalType: 'address', name: 'inputToken', type: 'address' },
          { internalType: 'address', name: 'outputToken', type: 'address' },
          { internalType: 'uint256', name: 'inputAmount', type: 'uint256' },
          { internalType: 'uint256', name: 'minOutputAmount', type: 'uint256' },
          { internalType: 'bytes', name: 'permitData', type: 'bytes' },
        ],
        internalType: 'struct IPortalTradeV2.ExactInputParams',
        name: 'params',
        type: 'tuple',
      },
    ],
    name: 'swapExactInput',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      {
        components: [
          { internalType: 'address', name: 'inputToken', type: 'address' },
          { internalType: 'address', name: 'outputToken', type: 'address' },
          { internalType: 'uint256', name: 'inputAmount', type: 'uint256' },
        ],
        internalType: 'struct IPortalTradeV2.QuoteExactInputParams',
        name: 'params',
        type: 'tuple',
      },
    ],
    name: 'quoteExactInput',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: '', type: 'address' }],
    name: 'getTokenV7',
    outputs: [
      {
        components: [
          { internalType: 'enum IPortalTypes.TokenStatus', name: 'status', type: 'uint8' },
          { internalType: 'uint256', name: 'reserve', type: 'uint256' },
          { internalType: 'uint256', name: 'circulatingSupply', type: 'uint256' },
          { internalType: 'uint256', name: 'price', type: 'uint256' },
          { internalType: 'enum IPortalTypes.TokenVersion', name: 'tokenVersion', type: 'uint8' },
          { internalType: 'uint256', name: 'r', type: 'uint256' },
          { internalType: 'uint256', name: 'h', type: 'uint256' },
          { internalType: 'uint256', name: 'k', type: 'uint256' },
          { internalType: 'uint256', name: 'dexSupplyThresh', type: 'uint256' },
          { internalType: 'address', name: 'quoteTokenAddress', type: 'address' },
          { internalType: 'bool', name: 'nativeToQuoteSwapEnabled', type: 'bool' },
          { internalType: 'bytes32', name: 'extensionID', type: 'bytes32' },
          { internalType: 'uint256', name: 'taxRate', type: 'uint256' },
          { internalType: 'address', name: 'pool', type: 'address' },
          { internalType: 'uint256', name: 'progress', type: 'uint256' },
          { internalType: 'enum IPortalTypes.V3LPFeeProfile', name: 'lpFeeProfile', type: 'uint8' },
          { internalType: 'enum IPortalTypes.DEXId', name: 'dexId', type: 'uint8' },
        ],
        internalType: 'struct IPortalTypes.TokenStateV7',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export function getFlapContracts(chainId: number) {
  return INTERNAL_POOL_CONTRACTS.flap[chainId as 56];
}
