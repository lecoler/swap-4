import { INTERNAL_POOL_CONTRACTS } from './internal-pool-contracts';

export const fourMemeAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
      { internalType: 'uint256', name: 'maxFunds', type: 'uint256' },
    ],
    name: 'buyToken',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'funds', type: 'uint256' },
      { internalType: 'uint256', name: 'minAmount', type: 'uint256' },
    ],
    name: 'buyTokenAMAP',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
      { internalType: 'uint256', name: 'minFunds', type: 'uint256' },
    ],
    name: 'sellToken',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: '', type: 'address' }],
    name: '_tokenInfos',
    outputs: [
      { internalType: 'address', name: 'base', type: 'address' },
      { internalType: 'address', name: 'quote', type: 'address' },
      { internalType: 'uint256', name: 'template', type: 'uint256' },
      { internalType: 'uint256', name: 'totalSupply', type: 'uint256' },
      { internalType: 'uint256', name: 'maxOffers', type: 'uint256' },
      { internalType: 'uint256', name: 'maxRaising', type: 'uint256' },
      { internalType: 'uint256', name: 'launchTime', type: 'uint256' },
      { internalType: 'uint256', name: 'offers', type: 'uint256' },
      { internalType: 'uint256', name: 'funds', type: 'uint256' },
      { internalType: 'uint256', name: 'lastPrice', type: 'uint256' },
      { internalType: 'uint256', name: 'K', type: 'uint256' },
      { internalType: 'uint256', name: 'T', type: 'uint256' },
      { internalType: 'uint256', name: 'status', type: 'uint256' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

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
