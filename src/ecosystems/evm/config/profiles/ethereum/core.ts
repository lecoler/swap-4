import { getEvmChainDescriptor } from '../../../../../config/evm-chains';
import type { EvmCoreProfile } from '../../chain-registration';
import { ETHEREUM_WETH_ADDRESS } from './addresses';

export const ETHEREUM_CORE_PROFILE = {
  descriptor: getEvmChainDescriptor(1),
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  expectedBlockTimeMs: 12_000,
  feeConfigVersion: '1',
  explorer: { url: 'https://etherscan.io' },
  wrappedNative: {
    symbol: 'WETH',
    address: ETHEREUM_WETH_ADDRESS,
    decimals: 18,
    standard: 'weth9',
  },
  rpcPolicy: {
    endpointSource: 'rpc-json',
    startupSelection: 'primary-only',
    fullSelection: 'idle-after-primary-content',
  },
  capabilities: {
    routeFi: true,
    handler: 'internal-anchor',
    poolDetection: false,
    internalPools: [],
    marketFallback: 'highest-volume',
    riskDetection: true,
    kline: true,
    currentPrice: true,
  },
} as const satisfies EvmCoreProfile<1>;
