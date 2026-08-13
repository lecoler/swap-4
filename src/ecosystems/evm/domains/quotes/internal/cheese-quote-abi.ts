export const cheeseQuoteAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'fundManager', type: 'address' },
      { internalType: 'uint256', name: 'quoteIn', type: 'uint256' },
    ],
    name: 'quoteBuyBondingCurve',
    outputs: [{ internalType: 'uint256', name: 'tokensOut', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'fundManager', type: 'address' },
      { internalType: 'uint256', name: 'baseIn', type: 'uint256' },
    ],
    name: 'quoteSellBondingCurve',
    outputs: [{ internalType: 'uint256', name: 'quoteOutAfterFee', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
