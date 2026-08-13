export const cheeseTradeAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'fundManager', type: 'address' },
      { internalType: 'uint256', name: 'amountIn', type: 'uint256' },
      { internalType: 'uint256', name: 'minTokensOut', type: 'uint256' },
    ],
    name: 'buyBondingCurve',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'fundManager', type: 'address' },
      { internalType: 'uint256', name: 'amountIn', type: 'uint256' },
      { internalType: 'uint256', name: 'minTokensOut', type: 'uint256' },
    ],
    name: 'buyBondingCurveAndGraduate',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'fundManager', type: 'address' },
      { internalType: 'uint256', name: 'baseIn', type: 'uint256' },
      { internalType: 'uint256', name: 'minQuoteOut', type: 'uint256' },
    ],
    name: 'sellBondingCurve',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [],
    name: 'AutoFinalizeAborted',
    type: 'error',
  },
] as const;
