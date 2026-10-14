import { validateSources } from '../../shared/validate-sources.mjs';
import { CHAIN } from './deployment.mjs';
const samples = [
  ['ETH-USDC', '0x0000000000000000000000000000000000000000', CHAIN.usdg],
  ['USDC-cbBTC', CHAIN.usdg, '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf'],
  ['EURC-USDC', '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42', CHAIN.usdg],
  ['USDC-AERO', CHAIN.usdg, '0x940181a94a35a4569e4529a3cdfb74e38fd98631'],
];
await validateSources({ chainId: 8453, slug: 'base', samples, directory: new URL('../../../../.tmp/base-swap/', import.meta.url) });
