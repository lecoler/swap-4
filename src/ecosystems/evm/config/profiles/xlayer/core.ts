import type { EvmChainDescriptor } from '../../../../../config/evm-chains';
import type { AppChain } from '../../chains';
import type { EvmCoreProfile } from '../../chain-registration';
import { MULTICALL3_ADDRESS } from '../../chain-addresses';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_WOKB_ADDRESS,
} from './addresses';

export const X_LAYER_DESCRIPTOR = {
  chainId: X_LAYER_CHAIN_ID,
  key: 'xlayer',
  name: 'X Layer',
  iconSrc: '/assets/chains/xlayer.webp',
} as const satisfies EvmChainDescriptor;

export const X_LAYER_CHAIN = {
  id: X_LAYER_CHAIN_ID,
  key: X_LAYER_DESCRIPTOR.key,
  name: X_LAYER_DESCRIPTOR.name,
  geckoNetwork: 'x-layer',
  feeConfigVersion: '1',
  expectedBlockTimeMs: 1_000,
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  blockExplorerUrl: 'https://www.oklink.com/zh-hans/x-layer/evm',
  blockExplorerIconSrc: '/assets/chains/xlayer.webp',
  multicall3Address: MULTICALL3_ADDRESS,
  wrappedNative: {
    symbol: 'WOKB',
    address: X_LAYER_WOKB_ADDRESS,
    decimals: 18,
    standard: 'weth9',
  },
} as const satisfies AppChain;

export const X_LAYER_CORE_PROFILE = {
  descriptor: X_LAYER_DESCRIPTOR,
  nativeCurrency: X_LAYER_CHAIN.nativeCurrency,
  expectedBlockTimeMs: X_LAYER_CHAIN.expectedBlockTimeMs,
  feeConfigVersion: X_LAYER_CHAIN.feeConfigVersion,
  explorer: {
    url: X_LAYER_CHAIN.blockExplorerUrl,
    iconSrc: X_LAYER_CHAIN.blockExplorerIconSrc,
  },
  wrappedNative: X_LAYER_CHAIN.wrappedNative,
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
    marketFallback: 'strict-pair',
    riskDetection: true,
    kline: true,
    currentPrice: true,
  },
} as const satisfies EvmCoreProfile<typeof X_LAYER_CHAIN_ID>;
