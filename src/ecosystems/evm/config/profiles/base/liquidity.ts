import type { EvmLiquidityProfile } from '../../chain-registration';
import { BASE_WETH_ADDRESS } from '../../chain-addresses';

export const BASE_LIQUIDITY_PROFILE = {
  chainId: 8453,
  estimateContractGasBeforeSubmit: true,
  dexConfigs: [
    {
      dexType: 'uniswap-v2',
      chainId: 8453,
      label: 'Uniswap V2',
      enabled: true,
      factory: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6',
      router: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24',
      wrappedNative: BASE_WETH_ADDRESS,
      supportsFeeOnTransferNativeRemoval: true,
      sourceUrl: 'https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments',
      verifiedAt: '2026-08-17',
    },
    {
      dexType: 'uniswap-v3',
      chainId: 8453,
      label: 'Uniswap V3',
      enabled: true,
      factory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
      positionManager: '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1',
      wrappedNative: BASE_WETH_ADDRESS,
      feeTiers: [
        { fee: 3000, label: '0.3%', tickSpacing: 60 },
        { fee: 500, label: '0.05%', tickSpacing: 10 },
        { fee: 100, label: '0.01%', tickSpacing: 1 },
        { fee: 10000, label: '1%', tickSpacing: 200 },
      ],
      sourceUrl: 'https://docs.uniswap.org/contracts/v3/deployments/v3-base-deployments',
      verifiedAt: '2026-07-22',
    },
  ],
} as const satisfies EvmLiquidityProfile<8453>;
