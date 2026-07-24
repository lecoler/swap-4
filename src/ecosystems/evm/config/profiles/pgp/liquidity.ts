import type { EvmLiquidityProfile } from '../../chain-registration';
import {
  PGP_CHAIN_ID,
  PGP_V2_FACTORY_ADDRESS,
  PGP_V2_ROUTER_ADDRESS,
  PGP_WPGA_ADDRESS,
} from './addresses';

export const PGP_LIQUIDITY_PROFILE = {
  chainId: PGP_CHAIN_ID,
  estimateContractGasBeforeSubmit: true,
  dexConfigs: [
    {
      dexType: 'pgpswap-v2',
      chainId: PGP_CHAIN_ID,
      label: 'PGPSwap V2',
      enabled: true,
      factory: PGP_V2_FACTORY_ADDRESS,
      router: PGP_V2_ROUTER_ADDRESS,
      wrappedNative: PGP_WPGA_ADDRESS,
      swapFeeBps: 30,
      sourceUrl: 'https://pgp.elastos.io',
      verifiedAt: '2026-07-24',
    },
  ],
} as const satisfies EvmLiquidityProfile<typeof PGP_CHAIN_ID>;
