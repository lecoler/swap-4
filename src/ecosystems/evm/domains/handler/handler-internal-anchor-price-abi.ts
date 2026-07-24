export const handlerInternalAnchorPriceAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'quoteEngine', type: 'address' },
      { internalType: 'address[]', name: 'tokens', type: 'address[]' },
    ],
    name: 'getTokenPrices',
    outputs: [
      {
        components: [
          { internalType: 'enum Handler.PriceStatus', name: 'status', type: 'uint8' },
          { internalType: 'enum Handler.PriceSource', name: 'source', type: 'uint8' },
          { internalType: 'int256', name: 'priceUsdX18', type: 'int256' },
          { internalType: 'uint256', name: 'quoteSpotDeviationBps', type: 'uint256' },
        ],
        internalType: 'struct Handler.PriceResult[]',
        name: 'results',
        type: 'tuple[]',
      },
    ],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;
