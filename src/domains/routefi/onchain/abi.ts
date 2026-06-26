export const QUOTE_PARAMS_COMPONENTS = [
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'feeMode', type: 'uint8' },
] as const;

export const LEG_COMPONENTS = [
  { name: 'protocolType', type: 'uint8' },
  { name: 'venueKey', type: 'bytes32' },
  { name: 'adapter', type: 'address' },
  { name: 'tokenIn', type: 'address' },
  { name: 'tokenOut', type: 'address' },
  { name: 'pool', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'adapterData', type: 'bytes' },
  { name: 'poolHops', type: 'uint8' },
] as const;

export const ROUTE_COMPONENTS = [
  { name: 'legs', type: 'tuple[]', components: LEG_COMPONENTS },
  { name: 'poolHopCount', type: 'uint8' },
  { name: 'routeHash', type: 'bytes32' },
] as const;

export const QUOTE_RESULT_COMPONENTS = [
  { name: 'ok', type: 'bool' },
  { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOut', type: 'uint256' },
  { name: 'amountOutMin', type: 'uint256' },
  { name: 'requiredAmountIn', type: 'uint256' },
  { name: 'maxAmountIn', type: 'uint256' },
  { name: 'feeAmount', type: 'uint256' },
  { name: 'feeToken', type: 'address' },
  { name: 'candidateCount', type: 'uint256' },
  { name: 'failedCandidateCount', type: 'uint256' },
  { name: 'reason', type: 'bytes32' },
] as const;

export const QUOTE_ENGINE_ABI = [
  {
    type: 'function',
    name: 'quoteBestExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
  {
    type: 'function',
    name: 'quoteBestExactOutput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
  {
    type: 'function',
    name: 'quoteRouteExactInput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
  {
    type: 'function',
    name: 'quoteRouteExactOutput',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
      { name: 'slippageBps', type: 'uint16' },
    ],
    outputs: [{ name: 'result', type: 'tuple', components: QUOTE_RESULT_COMPONENTS }],
  },
] as const;

export const SWAP_EXECUTOR_ABI = [
  {
    type: 'function',
    name: 'swapExactInputWithRoute',
    stateMutability: 'payable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
      { name: 'userMinOut', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ name: 'amountOut', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'swapBestExactInput',
    stateMutability: 'payable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'userMinOut', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [{ name: 'amountOut', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'swapExactOutputWithRoute',
    stateMutability: 'payable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'route', type: 'tuple', components: ROUTE_COMPONENTS },
      { name: 'requestedAmountOut', type: 'uint256' },
      { name: 'maxAmountIn', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [
      { name: 'amountInUsed', type: 'uint256' },
      { name: 'amountOut', type: 'uint256' },
    ],
  },
  {
    type: 'function',
    name: 'swapBestExactOutput',
    stateMutability: 'payable',
    inputs: [
      { name: 'params', type: 'tuple', components: QUOTE_PARAMS_COMPONENTS },
      { name: 'requestedAmountOut', type: 'uint256' },
      { name: 'maxAmountIn', type: 'uint256' },
      { name: 'recipient', type: 'address' },
      { name: 'deadline', type: 'uint256' },
    ],
    outputs: [
      { name: 'amountInUsed', type: 'uint256' },
      { name: 'amountOut', type: 'uint256' },
    ],
  },
] as const;

export const ERC20_ABI = [
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'symbol',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'string' }],
  },
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'owner', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;
