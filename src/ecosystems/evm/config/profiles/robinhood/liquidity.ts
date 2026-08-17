import type { EvmLiquidityProfile } from '../../chain-registration';
import {
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS,
  ROBINHOOD_UNISWAP_V2_ROUTER_ADDRESS,
  ROBINHOOD_UNISWAP_V3_FACTORY_ADDRESS,
  ROBINHOOD_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
} from './addresses';

export const ROBINHOOD_LIQUIDITY_PROFILE = {
  chainId: ROBINHOOD_CHAIN_ID,
  estimateContractGasBeforeSubmit: true,
  dexConfigs: [
    {
      dexType: 'uniswap-v2',
      chainId: ROBINHOOD_CHAIN_ID,
      label: 'Uniswap V2',
      enabled: true,
      factory: ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS,
      router: ROBINHOOD_UNISWAP_V2_ROUTER_ADDRESS,
      wrappedNative: ROBINHOOD_WETH_ADDRESS,
      supportsFeeOnTransferNativeRemoval: true,
      sourceUrl: 'https://developers.uniswap.org/docs/protocols/v2/deployments',
      verifiedAt: '2026-08-17',
    },
    {
      dexType: 'uniswap-v3',
      chainId: ROBINHOOD_CHAIN_ID,
      label: 'Uniswap V3',
      enabled: true,
      factory: ROBINHOOD_UNISWAP_V3_FACTORY_ADDRESS,
      positionManager: ROBINHOOD_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
      wrappedNative: ROBINHOOD_WETH_ADDRESS,
      feeTiers: [
        { fee: 100, label: '0.01%', tickSpacing: 1 },
        { fee: 500, label: '0.05%', tickSpacing: 10 },
        { fee: 3000, label: '0.3%', tickSpacing: 60 },
        { fee: 10000, label: '1%', tickSpacing: 200 },
      ],
      sourceUrl:
        'https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments',
      verifiedAt: '2026-08-07',
    },
  ],
} as const satisfies EvmLiquidityProfile<typeof ROBINHOOD_CHAIN_ID>;
