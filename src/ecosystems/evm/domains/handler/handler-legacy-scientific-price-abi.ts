export const handlerLegacyScientificPriceAbi = [
  {
    inputs: [
      {
        components: [
          { name: 'quoteEngine', type: 'address' },
          { name: 'swapExecutor', type: 'address' },
        ],
        name: 'routeFi',
        type: 'tuple',
      },
      {
        components: [
          { name: 'kind', type: 'uint8' },
          { name: 'token', type: 'address' },
        ],
        name: 'requests',
        type: 'tuple[]',
      },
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
