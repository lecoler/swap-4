import { validateSources } from '../../shared/validate-sources.mjs';
import { CHAIN } from './deployment.mjs';
await validateSources({ chainId: 42161, slug: 'arbitrum', samples: [
  ['ETH-USDC', '0x0000000000000000000000000000000000000000', CHAIN.usdg],
  ['USDC-ARB', CHAIN.usdg, '0x912ce59144191c1204e64559fe8253a0e49e6548'],
], directory: new URL('../../../../.tmp/arbitrum-swap/', import.meta.url) });
