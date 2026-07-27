import type { EvmHandlerProfile } from '../../chain-registration';

export const BSC_HANDLER_PROFILE = {
  chainId: 56,
  address: '0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48',
  schemaVersion: 'bsc-handler-v1',
  priceMode: 'legacy',
  poolDetection: true,
  routedTax: true,
  independentTax: true,
  taxSampleWei: 1_000_000_000_000_000n,
  v2RoutingHandler: {
    status: 'planned',
  },
} as const satisfies EvmHandlerProfile<56>;
