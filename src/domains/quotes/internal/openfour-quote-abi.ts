export const openFourQuoteAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'address', name: 'trader', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
      { internalType: 'uint256', name: 'options', type: 'uint256' },
      { internalType: 'bytes', name: 'proof', type: 'bytes' },
    ],
    name: 'estimateBuy',
    outputs: [
      {
        components: [
          { internalType: 'uint256', name: 'curveQuote', type: 'uint256' },
          { internalType: 'uint256', name: 'totalFee', type: 'uint256' },
          { internalType: 'uint256', name: 'userPays', type: 'uint256' },
          { internalType: 'uint256', name: 'userReceives', type: 'uint256' },
          { internalType: 'uint256', name: 'tokenAmount', type: 'uint256' },
          { internalType: 'uint256', name: 'executionPrice', type: 'uint256' },
        ],
        internalType: 'struct TradeEstimate',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'address', name: 'trader', type: 'address' },
      { internalType: 'uint256', name: 'maxQuotePayAmount', type: 'uint256' },
      { internalType: 'uint256', name: 'options', type: 'uint256' },
      { internalType: 'bytes', name: 'proof', type: 'bytes' },
    ],
    name: 'estimateBuyByBudget',
    outputs: [
      {
        components: [
          { internalType: 'uint256', name: 'curveQuote', type: 'uint256' },
          { internalType: 'uint256', name: 'totalFee', type: 'uint256' },
          { internalType: 'uint256', name: 'userPays', type: 'uint256' },
          { internalType: 'uint256', name: 'userReceives', type: 'uint256' },
          { internalType: 'uint256', name: 'tokenAmount', type: 'uint256' },
          { internalType: 'uint256', name: 'executionPrice', type: 'uint256' },
        ],
        internalType: 'struct TradeEstimate',
        name: 'estimate',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'address', name: 'trader', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
      { internalType: 'uint256', name: 'options', type: 'uint256' },
      { internalType: 'bytes', name: 'proof', type: 'bytes' },
    ],
    name: 'estimateSell',
    outputs: [
      {
        components: [
          { internalType: 'uint256', name: 'curveQuote', type: 'uint256' },
          { internalType: 'uint256', name: 'totalFee', type: 'uint256' },
          { internalType: 'uint256', name: 'userPays', type: 'uint256' },
          { internalType: 'uint256', name: 'userReceives', type: 'uint256' },
          { internalType: 'uint256', name: 'tokenAmount', type: 'uint256' },
          { internalType: 'uint256', name: 'executionPrice', type: 'uint256' },
        ],
        internalType: 'struct TradeEstimate',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
