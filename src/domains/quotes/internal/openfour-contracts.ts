import { INTERNAL_POOL_CONTRACTS } from './internal-pool-contracts';

export const OPEN_FOUR_OPTIONS = 0n;
export const OPEN_FOUR_PROOF = '0x' as const;

export const openFourMemeAbi = [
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
  {
    inputs: [{ internalType: 'address', name: 'token_', type: 'address' }],
    name: 'tokens',
    outputs: [
      { internalType: 'uint32', name: 'version', type: 'uint32' },
      { internalType: 'address', name: 'creator', type: 'address' },
      { internalType: 'uint256', name: 'presetId', type: 'uint256' },
      { internalType: 'address', name: 'token', type: 'address' },
      { internalType: 'string', name: 'name', type: 'string' },
      { internalType: 'string', name: 'symbol', type: 'string' },
      { internalType: 'uint256', name: 'maxSupply', type: 'uint256' },
      { internalType: 'uint256', name: 'saleAmount', type: 'uint256' },
      { internalType: 'uint256', name: 'raiseAmount', type: 'uint256' },
      { internalType: 'address', name: 'quoteAsset', type: 'address' },
      { internalType: 'address', name: 'vault', type: 'address' },
      { internalType: 'address', name: 'curveModule', type: 'address' },
      { internalType: 'address', name: 'tradeModule', type: 'address' },
      { internalType: 'address', name: 'migrateModule', type: 'address' },
      { internalType: 'address', name: 'tokenModule', type: 'address' },
      { internalType: 'address', name: 'customData', type: 'address' },
      { internalType: 'uint256', name: 'createBlock', type: 'uint256' },
      { internalType: 'bool', name: 'exists', type: 'bool' },
      { internalType: 'bool', name: 'paused', type: 'bool' },
      { internalType: 'bool', name: 'antiSniperEnabled', type: 'bool' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export const openFourMemeHelperAbi = [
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
  {
    inputs: [{ internalType: 'address', name: 'token', type: 'address' }],
    name: 'getCurveLiquiditySnapshot',
    outputs: [
      {
        components: [
          { internalType: 'bool', name: 'available', type: 'bool' },
          { internalType: 'uint256', name: 'initialQuoteLiquidity', type: 'uint256' },
          { internalType: 'uint256', name: 'initialTokenLiquidity', type: 'uint256' },
          { internalType: 'uint256', name: 'currentQuoteLiquidity', type: 'uint256' },
          { internalType: 'uint256', name: 'currentTokenLiquidity', type: 'uint256' },
          { internalType: 'uint256', name: 'remainingForSale', type: 'uint256' },
          { internalType: 'uint256', name: 'totalRaised', type: 'uint256' },
          { internalType: 'uint256', name: 'lastPrice', type: 'uint256' },
        ],
        internalType: 'struct OpenFourTypes.CurveLiquiditySnapshot',
        name: 'snapshot',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export const openFourTokenPhaseAbi = [
  {
    inputs: [],
    name: 'tokenPhase',
    outputs: [{ internalType: 'uint8', name: '', type: 'uint8' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export function getOpenFourContracts(chainId: number) {
  return INTERNAL_POOL_CONTRACTS.openfour[chainId as 56];
}
