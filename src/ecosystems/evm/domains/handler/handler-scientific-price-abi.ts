export const handlerScientificPriceAbi = [
  {
    inputs: [
      { name: 'quoteEngine', type: 'address' },
      { name: 'tokens', type: 'address[]' },
    ],
    name: 'getTokenPricesV2',
    outputs: [
      {
        components: [
          { name: 'status', type: 'uint8' },
          { name: 'source', type: 'uint8' },
          { name: 'priceUsdMantissa', type: 'uint256' },
          { name: 'priceUsdExponent10', type: 'int32' },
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
