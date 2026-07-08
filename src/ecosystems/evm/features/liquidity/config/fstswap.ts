import type { LiquidityDexConfig } from '../types';

const FSTSWAP_SOURCE = 'https://bscscan.com/address';

export const FSTSWAP_LIQUIDITY_CONFIGS: LiquidityDexConfig[] = [
  {
    dexType: 'fstswap-v2',
    chainId: 56,
    label: 'FST',
    enabled: true,
    factory: '0x9A272d734c5a0d7d84E0a892e891a553e8066dce',
    router: '0x1B6C9c20693afDE803B27F8782156c0f892ABC2d',
    wrappedNative: '0x0efb5FD2402A0967B92551d6AF54De148504A115',
    sourceUrl: `${FSTSWAP_SOURCE}/0x9A272d734c5a0d7d84E0a892e891a553e8066dce#code`,
    verifiedAt: '2026-07-08',
  },
];
