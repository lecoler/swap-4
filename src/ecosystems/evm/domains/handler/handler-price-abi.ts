import { HANDLER_ROUTEFI_CONTRACTS_COMPONENTS } from './handler-routefi-abi';

export const handlerPriceAbi = [
  {
    inputs: [
      {
        components: HANDLER_ROUTEFI_CONTRACTS_COMPONENTS,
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
    name: 'getTokenPrices',
    outputs: [{ name: 'prices', type: 'int256[]' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;
