import type { EvmChainDescriptor } from '../../../../../config/evm-chains';
import type { AppChain } from '../../chains';
import type { EvmCoreProfile } from '../../chain-registration';
import {
  PGP_CHAIN_ID,
  PGP_MULTICALL3_ADDRESS,
  PGP_WPGA_ADDRESS,
} from './addresses';

export const PGP_DESCRIPTOR = {
  chainId: PGP_CHAIN_ID,
  key: 'pgp',
  name: 'PGP',
  iconSrc: '/assets/chains/pga.webp',
} as const satisfies EvmChainDescriptor;

export const PGP_CHAIN = {
  id: PGP_CHAIN_ID,
  key: PGP_DESCRIPTOR.key,
  name: PGP_DESCRIPTOR.name,
  geckoNetwork: null,
  feeConfigVersion: '1',
  expectedBlockTimeMs: 3_000,
  supportsEip1559: false,
  transactionType: 'legacy',
  nativeCurrency: { name: 'PGA', symbol: 'PGA', decimals: 18 },
  blockExplorerUrl: 'https://pgp.elastos.io',
  blockExplorerIconSrc: '/assets/chains/pgp.svg',
  multicall3Address: PGP_MULTICALL3_ADDRESS,
  wrappedNative: {
    symbol: 'WPGA',
    address: PGP_WPGA_ADDRESS,
    decimals: 18,
    standard: 'weth9',
  },
} as const satisfies AppChain;

export const PGP_CORE_PROFILE = {
  descriptor: PGP_DESCRIPTOR,
  nativeCurrency: PGP_CHAIN.nativeCurrency,
  expectedBlockTimeMs: PGP_CHAIN.expectedBlockTimeMs,
  feeConfigVersion: PGP_CHAIN.feeConfigVersion,
  explorer: {
    url: PGP_CHAIN.blockExplorerUrl,
    iconSrc: PGP_CHAIN.blockExplorerIconSrc,
  },
  wrappedNative: PGP_CHAIN.wrappedNative,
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
    riskDetection: false,
    kline: false,
    currentPrice: true,
  },
} as const satisfies EvmCoreProfile<typeof PGP_CHAIN_ID>;
