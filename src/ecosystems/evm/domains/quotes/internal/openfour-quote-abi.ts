export const openFourQuoteAbi = [
  {
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'trader', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'options', type: 'uint256' },
      { name: 'proof', type: 'bytes' },
    ],
    name: 'estimateBuy',
    outputs: [
      {
        components: [
          { name: 'curveQuote', type: 'uint256' },
          { name: 'totalFee', type: 'uint256' },
          { name: 'userPays', type: 'uint256' },
          { name: 'userReceives', type: 'uint256' },
          { name: 'tokenAmount', type: 'uint256' },
          { name: 'executionPrice', type: 'uint256' },
        ],
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'trader', type: 'address' },
      { name: 'maxQuotePayAmount', type: 'uint256' },
      { name: 'options', type: 'uint256' },
      { name: 'proof', type: 'bytes' },
    ],
    name: 'estimateBuyByBudget',
    outputs: [
      {
        components: [
          { name: 'curveQuote', type: 'uint256' },
          { name: 'totalFee', type: 'uint256' },
          { name: 'userPays', type: 'uint256' },
          { name: 'userReceives', type: 'uint256' },
          { name: 'tokenAmount', type: 'uint256' },
          { name: 'executionPrice', type: 'uint256' },
        ],
        name: 'estimate',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'trader', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'options', type: 'uint256' },
      { name: 'proof', type: 'bytes' },
    ],
    name: 'estimateSell',
    outputs: [
      {
        components: [
          { name: 'curveQuote', type: 'uint256' },
          { name: 'totalFee', type: 'uint256' },
          { name: 'userPays', type: 'uint256' },
          { name: 'userReceives', type: 'uint256' },
          { name: 'tokenAmount', type: 'uint256' },
          { name: 'executionPrice', type: 'uint256' },
        ],
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
