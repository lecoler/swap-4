import type { EvmChainDescriptor } from '../../../../../config/evm-chains';
import type { AppChain } from '../../chains';
import type { EvmCoreProfile } from '../../chain-registration';
import {
  PGP_CHAIN_ID,
  PGP_MULTICALL3_ADDRESS,
  PGP_WPGA_ADDRESS,
} from './addresses';

export const PGP_CANDIDATE_DESCRIPTOR = {
  chainId: PGP_CHAIN_ID,
  key: 'pgp',
  name: 'PGP',
  iconSrc: '/assets/chains/pga.webp',
} as const satisfies EvmChainDescriptor;

export const PGP_CANDIDATE_CHAIN = {
  id: PGP_CHAIN_ID,
  key: PGP_CANDIDATE_DESCRIPTOR.key,
  name: PGP_CANDIDATE_DESCRIPTOR.name,
  geckoNetwork: null,
  feeConfigVersion: '1',
  expectedBlockTimeMs: 3_000,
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
  descriptor: PGP_CANDIDATE_DESCRIPTOR,
  nativeCurrency: PGP_CANDIDATE_CHAIN.nativeCurrency,
  expectedBlockTimeMs: PGP_CANDIDATE_CHAIN.expectedBlockTimeMs,
  feeConfigVersion: PGP_CANDIDATE_CHAIN.feeConfigVersion,
  explorer: {
    url: PGP_CANDIDATE_CHAIN.blockExplorerUrl,
    iconSrc: PGP_CANDIDATE_CHAIN.blockExplorerIconSrc,
  },
  wrappedNative: PGP_CANDIDATE_CHAIN.wrappedNative,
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
