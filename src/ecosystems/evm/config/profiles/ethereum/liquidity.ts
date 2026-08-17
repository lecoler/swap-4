import type { EvmLiquidityProfile } from '../../chain-registration';
import {
  ETHEREUM_UNISWAP_V2_FACTORY_ADDRESS,
  ETHEREUM_UNISWAP_V2_ROUTER_ADDRESS,
  ETHEREUM_UNISWAP_V3_FACTORY_ADDRESS,
  ETHEREUM_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
  ETHEREUM_WETH_ADDRESS,
} from './addresses';

export const ETHEREUM_LIQUIDITY_PROFILE = {
  chainId: 1,
  estimateContractGasBeforeSubmit: true,
  dexConfigs: [
    {
      dexType: 'uniswap-v2',
      chainId: 1,
      label: 'Uniswap V2',
      enabled: true,
      factory: ETHEREUM_UNISWAP_V2_FACTORY_ADDRESS,
      router: ETHEREUM_UNISWAP_V2_ROUTER_ADDRESS,
      wrappedNative: ETHEREUM_WETH_ADDRESS,
      supportsFeeOnTransferNativeRemoval: true,
      sourceUrl: 'https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments',
      verifiedAt: '2026-08-17',
    },
    {
      dexType: 'uniswap-v3',
      chainId: 1,
      label: 'Uniswap V3',
      enabled: true,
      factory: ETHEREUM_UNISWAP_V3_FACTORY_ADDRESS,
      positionManager: ETHEREUM_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
      wrappedNative: ETHEREUM_WETH_ADDRESS,
      feeTiers: [
        { fee: 3000, label: '0.3%', tickSpacing: 60 },
        { fee: 500, label: '0.05%', tickSpacing: 10 },
        { fee: 100, label: '0.01%', tickSpacing: 1 },
        { fee: 10000, label: '1%', tickSpacing: 200 },
      ],
      sourceUrl: 'https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments',
      verifiedAt: '2026-07-24',
    },
  ],
} as const satisfies EvmLiquidityProfile<1>;
