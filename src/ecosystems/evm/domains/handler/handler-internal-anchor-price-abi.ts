export const handlerInternalAnchorPriceAbi = [
  {
    inputs: [
      { name: 'quoteEngine', type: 'address' },
      { name: 'tokens', type: 'address[]' },
    ],
    name: 'getTokenPrices',
    outputs: [
      {
        components: [
          { name: 'status', type: 'uint8' },
          { name: 'source', type: 'uint8' },
          { name: 'priceUsdX18', type: 'int256' },
          { name: 'quoteSpotDeviationBps', type: 'uint256' },
        ],
        name: 'results',
        type: 'tuple[]',
      },
    ],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;
