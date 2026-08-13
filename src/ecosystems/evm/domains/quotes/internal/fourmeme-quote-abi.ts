export const fourMemeQuoteAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'amountEth', type: 'uint256' },
    ],
    name: 'calcTokenOut',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'amountToken', type: 'uint256' },
    ],
    name: 'calcEthOut',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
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
