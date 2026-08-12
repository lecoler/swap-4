import type { EvmHandlerProfile } from '../../chain-registration';

export const BSC_HANDLER_PROFILE = {
  chainId: 56,
  address: '0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8',
  schemaVersion: 'bsc-handler-v3-scientific-price',
  priceMode: 'legacy',
  priceFormat: 'usd-scientific-v2',
  poolDetection: true,
  routedTax: true,
  independentTax: true,
  independentTaxProtocolTypes: [2, 4],
  allowUnscopedIndependentTax: true,
  taxSampleWei: 1_000_000_000_000_000n,
  v2RoutingHandler: {
    status: 'deployed',
    address: '0xa270A777C2E834719b3311f929eDA4160F4AA7F8',
    abiVersion: 'v2-routing-v1',
    cacheSchemaVersion: 2,
  },
} as const satisfies EvmHandlerProfile<56>;
