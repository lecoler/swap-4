export const fourMemeHelperTradeAbi = [
  {
    inputs: [
      { internalType: 'uint256', name: 'origin', type: 'uint256' },
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'address', name: 'to', type: 'address' },
      { internalType: 'uint256', name: 'funds', type: 'uint256' },
      { internalType: 'uint256', name: 'minAmount', type: 'uint256' },
    ],
    name: 'buyWithEth',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
] as const;

// `buyMemeToken2` ABI and lowercase `v3` route behavior were checked against the
// configured BSC proxy with a read-only eth_call; no transaction was broadcast.
export const fourMemeStockRouterTradeAbi = [
  {
    inputs: [
      {
        components: [
          { internalType: 'string', name: 'route', type: 'string' },
          { internalType: 'uint24', name: 'fee', type: 'uint24' },
          { internalType: 'address', name: 'factory', type: 'address' },
          { internalType: 'address', name: 'tokenMiddle', type: 'address' },
          { internalType: 'address', name: 'token', type: 'address' },
          { internalType: 'address', name: 'recipient', type: 'address' },
          { internalType: 'uint256', name: 'deadline', type: 'uint256' },
          { internalType: 'uint256', name: 'amountIn', type: 'uint256' },
          { internalType: 'uint256', name: 'amountOutMinimum', type: 'uint256' },
        ],
        internalType: 'struct SwapX.BuyMemeTokenParams2',
        name: 'params',
        type: 'tuple',
      },
    ],
    name: 'buyMemeToken2',
    outputs: [],
    stateMutability: 'payable',
    type: 'function',
  },
] as const;

export const fourMemeTradeAbi = [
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
] as const;
