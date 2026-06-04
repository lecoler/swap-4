import { INTERNAL_POOL_CONTRACTS } from './internal-pool-detector';

export const fourMemeHelperAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
      { internalType: 'uint256', name: 'funds', type: 'uint256' },
    ],
    name: 'tryBuy',
    outputs: [
      { internalType: 'address', name: 'tokenManager', type: 'address' },
      { internalType: 'address', name: 'quote', type: 'address' },
      { internalType: 'uint256', name: 'estimatedAmount', type: 'uint256' },
      { internalType: 'uint256', name: 'estimatedCost', type: 'uint256' },
      { internalType: 'uint256', name: 'estimatedFee', type: 'uint256' },
      { internalType: 'uint256', name: 'amountMsgValue', type: 'uint256' },
      { internalType: 'uint256', name: 'amountApproval', type: 'uint256' },
      { internalType: 'uint256', name: 'amountFunds', type: 'uint256' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
    ],
    name: 'trySell',
    outputs: [
      { internalType: 'address', name: 'tokenManager', type: 'address' },
      { internalType: 'address', name: 'quote', type: 'address' },
      { internalType: 'uint256', name: 'funds', type: 'uint256' },
      { internalType: 'uint256', name: 'fee', type: 'uint256' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export function getFourMemeContracts(chainId: number) {
  return INTERNAL_POOL_CONTRACTS.fourmeme[chainId as 56];
}
