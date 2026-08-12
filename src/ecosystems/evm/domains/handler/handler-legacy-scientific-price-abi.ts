export const handlerLegacyScientificPriceAbi = [
  {
    inputs: [
      {
        components: [
          { internalType: 'address', name: 'quoteEngine', type: 'address' },
          { internalType: 'address', name: 'swapExecutor', type: 'address' },
        ],
        internalType: 'struct Handler.RouteFiContracts',
        name: 'routeFi',
        type: 'tuple',
      },
      {
        components: [
          { internalType: 'enum Handler.PriceKind', name: 'kind', type: 'uint8' },
          { internalType: 'address', name: 'token', type: 'address' },
        ],
        internalType: 'struct Handler.PriceRequest[]',
        name: 'requests',
        type: 'tuple[]',
      },
    ],
    name: 'getTokenPricesV2',
    outputs: [
      {
        components: [
          { internalType: 'enum Handler.PriceStatus', name: 'status', type: 'uint8' },
          { internalType: 'enum Handler.PriceSource', name: 'source', type: 'uint8' },
          { internalType: 'uint256', name: 'priceUsdMantissa', type: 'uint256' },
          { internalType: 'int32', name: 'priceUsdExponent10', type: 'int32' },
          { internalType: 'uint256', name: 'quoteSpotDeviationBps', type: 'uint256' },
        ],
        internalType: 'struct Handler.PriceResultV2[]',
        name: 'results',
        type: 'tuple[]',
      },
    ],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;
