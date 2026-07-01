export const openFourTradeAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
      { internalType: 'uint256', name: 'maxQuoteAmount', type: 'uint256' },
      { internalType: 'uint256', name: 'options', type: 'uint256' },
      { internalType: 'bytes', name: 'proof', type: 'bytes' },
    ],
    name: 'buy',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'maxQuotePayAmount', type: 'uint256' },
      { internalType: 'uint256', name: 'minAmountOut', type: 'uint256' },
      { internalType: 'uint256', name: 'options', type: 'uint256' },
      { internalType: 'bytes', name: 'proof', type: 'bytes' },
    ],
    name: 'buyByBudget',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
      { internalType: 'uint256', name: 'minQuoteReceive', type: 'uint256' },
      { internalType: 'uint256', name: 'options', type: 'uint256' },
      { internalType: 'bytes', name: 'proof', type: 'bytes' },
    ],
    name: 'sell',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;
