import {
  HANDLER_QUOTE_PARAMS_COMPONENTS,
  HANDLER_ROUTE_COMPONENTS,
  HANDLER_ROUTEFI_CONTRACTS_COMPONENTS,
} from './handler-routefi-abi';

export const handlerRouteAwarePriceAbi = [
  {
    inputs: [
      {
        components: HANDLER_ROUTEFI_CONTRACTS_COMPONENTS,
        internalType: 'struct Handler.RouteFiContracts',
        name: 'routeFi',
        type: 'tuple',
      },
      {
        components: [
          { internalType: 'address', name: 'token', type: 'address' },
          {
            components: HANDLER_QUOTE_PARAMS_COMPONENTS,
            internalType: 'struct Handler.QuoteParams',
            name: 'params',
            type: 'tuple',
          },
          {
            components: HANDLER_ROUTE_COMPONENTS,
            internalType: 'struct Handler.Route',
            name: 'route',
            type: 'tuple',
          },
          { internalType: 'uint256', name: 'quotedAmountOut', type: 'uint256' },
        ],
        internalType: 'struct Handler.RoutedPriceRequest[]',
        name: 'requests',
        type: 'tuple[]',
      },
    ],
    name: 'getTokenPricesWithRoutes',
    outputs: [
      {
        components: [
          { internalType: 'enum Handler.PriceStatus', name: 'status', type: 'uint8' },
          { internalType: 'int256', name: 'priceUsdX18', type: 'int256' },
          { internalType: 'uint256', name: 'quoteSpotDeviationBps', type: 'uint256' },
        ],
        internalType: 'struct Handler.PriceResult[]',
        name: 'results',
        type: 'tuple[]',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;
