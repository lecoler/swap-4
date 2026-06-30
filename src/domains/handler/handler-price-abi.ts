export const handlerPriceAbi = [
  {
    inputs: [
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
    name: 'getTokenPrices',
    outputs: [{ internalType: 'int256[]', name: 'prices', type: 'int256[]' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;
