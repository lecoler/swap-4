import type { Abi } from 'viem';

const V2_TOKEN_COMPONENTS = [
  { type: 'address', name: 'token' },
  { type: 'uint8', name: 'decimals' },
] as const;

export const V2_ROUTING_HANDLER_ABI = [
  {
    type: 'function',
    name: 'quoteBestV2Route',
    stateMutability: 'view',
    inputs: [
      {
        type: 'tuple',
        name: 'request',
        components: [
          { type: 'uint8', name: 'quoteKind' },
          { type: 'address', name: 'router' },
          { type: 'address', name: 'wrappedNative' },
          { type: 'address', name: 'tokenIn' },
          { type: 'address', name: 'tokenOut' },
          { type: 'uint256', name: 'amountSpecified' },
          { type: 'uint16', name: 'executionSlippageBps' },
          { type: 'bool', name: 'nativeIn' },
          { type: 'bool', name: 'nativeOut' },
          { type: 'address[]', name: 'baseTokens' },
        ],
      },
    ],
    outputs: [
      {
        type: 'tuple',
        name: 'result',
        components: [
          { type: 'uint8', name: 'status' },
          {
            type: 'tuple',
            name: 'swap',
            components: [
              { type: 'uint8', name: 'method' },
              { type: 'address', name: 'router' },
              { type: 'uint256', name: 'quotedAmountIn' },
              { type: 'uint256', name: 'quotedAmountOut' },
              { type: 'uint256', name: 'amountIn' },
              { type: 'uint256', name: 'amountOut' },
              { type: 'uint256', name: 'amountOutMin' },
              { type: 'uint256', name: 'amountInMax' },
              { type: 'address[]', name: 'path' },
              { type: 'uint256', name: 'value' },
            ],
          },
          { type: 'uint256[]', name: 'amounts' },
          { type: 'uint256', name: 'candidateCount' },
          { type: 'uint256', name: 'failedCandidateCount' },
        ],
      },
    ],
  },
  {
    type: 'function',
    name: 'quoteV2Path',
    stateMutability: 'view',
    inputs: [
      {
        type: 'tuple',
        name: 'request',
        components: [
          { type: 'uint8', name: 'quoteKind' },
          { type: 'address', name: 'router' },
          { type: 'uint256', name: 'amountSpecified' },
          { type: 'uint16', name: 'executionSlippageBps' },
          { type: 'address[]', name: 'path' },
        ],
      },
    ],
    outputs: [
      {
        type: 'tuple',
        name: 'result',
        components: [
          { type: 'uint8', name: 'status' },
          { type: 'uint256', name: 'quotedAmountIn' },
          { type: 'uint256', name: 'quotedAmountOut' },
          { type: 'uint256', name: 'amountOutMin' },
          { type: 'uint256', name: 'amountInMax' },
          { type: 'uint256[]', name: 'amounts' },
        ],
      },
    ],
  },
  {
    type: 'function',
    name: 'getV2TokenUsdPrices',
    stateMutability: 'view',
    inputs: [
      {
        type: 'tuple[]',
        name: 'requests',
        components: [
          { type: 'address', name: 'router' },
          { type: 'tuple', name: 'targetToken', components: V2_TOKEN_COMPONENTS },
          { type: 'tuple[]', name: 'baseTokens', components: V2_TOKEN_COMPONENTS },
        ],
      },
    ],
    outputs: [
      {
        type: 'tuple[]',
        name: 'results',
        components: [
          { type: 'uint8', name: 'status' },
          { type: 'uint256', name: 'priceUsdX18' },
          { type: 'address[]', name: 'path' },
        ],
      },
    ],
  },
] as const satisfies Abi;

export const V2_ROUTER_SWAP_ABI = [
  {
    type: 'function',
    name: 'swapExactETHForTokensSupportingFeeOnTransferTokens',
    stateMutability: 'payable',
    inputs: [
      { type: 'uint256', name: 'amountOutMin' },
      { type: 'address[]', name: 'path' },
      { type: 'address', name: 'to' },
      { type: 'uint256', name: 'deadline' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'swapExactTokensForETHSupportingFeeOnTransferTokens',
    stateMutability: 'nonpayable',
    inputs: [
      { type: 'uint256', name: 'amountIn' },
      { type: 'uint256', name: 'amountOutMin' },
      { type: 'address[]', name: 'path' },
      { type: 'address', name: 'to' },
      { type: 'uint256', name: 'deadline' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'swapExactTokensForTokensSupportingFeeOnTransferTokens',
    stateMutability: 'nonpayable',
    inputs: [
      { type: 'uint256', name: 'amountIn' },
      { type: 'uint256', name: 'amountOutMin' },
      { type: 'address[]', name: 'path' },
      { type: 'address', name: 'to' },
      { type: 'uint256', name: 'deadline' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'swapETHForExactTokens',
    stateMutability: 'payable',
    inputs: [
      { type: 'uint256', name: 'amountOut' },
      { type: 'address[]', name: 'path' },
      { type: 'address', name: 'to' },
      { type: 'uint256', name: 'deadline' },
    ],
    outputs: [{ type: 'uint256[]', name: 'amounts' }],
  },
  {
    type: 'function',
    name: 'swapTokensForExactETH',
    stateMutability: 'nonpayable',
    inputs: [
      { type: 'uint256', name: 'amountOut' },
      { type: 'uint256', name: 'amountInMax' },
      { type: 'address[]', name: 'path' },
      { type: 'address', name: 'to' },
      { type: 'uint256', name: 'deadline' },
    ],
    outputs: [{ type: 'uint256[]', name: 'amounts' }],
  },
  {
    type: 'function',
    name: 'swapTokensForExactTokens',
    stateMutability: 'nonpayable',
    inputs: [
      { type: 'uint256', name: 'amountOut' },
      { type: 'uint256', name: 'amountInMax' },
      { type: 'address[]', name: 'path' },
      { type: 'address', name: 'to' },
      { type: 'uint256', name: 'deadline' },
    ],
    outputs: [{ type: 'uint256[]', name: 'amounts' }],
  },
] as const satisfies Abi;
