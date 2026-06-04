import { INTERNAL_POOL_CONTRACTS } from './internal-pool-detector';

export const flapAbi = [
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
] as const;

export function getFlapContracts(chainId: number) {
  return INTERNAL_POOL_CONTRACTS.flap[chainId as 56];
}
