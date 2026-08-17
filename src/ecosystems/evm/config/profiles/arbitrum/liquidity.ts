import type { EvmLiquidityProfile } from '../../chain-registration';
import {
  ARBITRUM_UNISWAP_V2_FACTORY_ADDRESS,
  ARBITRUM_UNISWAP_V2_ROUTER_ADDRESS,
  ARBITRUM_UNISWAP_V3_FACTORY_ADDRESS,
  ARBITRUM_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
  ARBITRUM_WETH_ADDRESS,
} from './addresses';

export const ARBITRUM_LIQUIDITY_PROFILE = {
  chainId: 42161,
  estimateContractGasBeforeSubmit: true,
  dexConfigs: [
    {
      dexType: 'uniswap-v2',
      chainId: 42161,
      label: 'Uniswap V2',
      enabled: true,
      factory: ARBITRUM_UNISWAP_V2_FACTORY_ADDRESS,
      router: ARBITRUM_UNISWAP_V2_ROUTER_ADDRESS,
      wrappedNative: ARBITRUM_WETH_ADDRESS,
      supportsFeeOnTransferNativeRemoval: true,
      sourceUrl: 'https://developers.uniswap.org/docs/protocols/v2/deployments',
      verifiedAt: '2026-08-17',
    },
    {
      dexType: 'uniswap-v3',
      chainId: 42161,
      label: 'Uniswap V3',
      enabled: true,
      factory: ARBITRUM_UNISWAP_V3_FACTORY_ADDRESS,
      positionManager: ARBITRUM_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
      wrappedNative: ARBITRUM_WETH_ADDRESS,
      feeTiers: [
        { fee: 3000, label: '0.3%', tickSpacing: 60 },
        { fee: 500, label: '0.05%', tickSpacing: 10 },
        { fee: 100, label: '0.01%', tickSpacing: 1 },
        { fee: 10000, label: '1%', tickSpacing: 200 },
      ],
      sourceUrl: 'https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments',
      verifiedAt: '2026-07-24',
    },
  ],
} as const satisfies EvmLiquidityProfile<42161>;
