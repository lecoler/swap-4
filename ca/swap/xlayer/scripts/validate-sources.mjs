import { validateSources } from '../../shared/validate-sources.mjs';
await validateSources({ chainId: 196, slug: 'xlayer', samples: [
  ['OKB-WETH', '0x0000000000000000000000000000000000000000', '0x5a77f1443d16ee5761d310e38b62f77f726bc71c'],
], directory: new URL('../../../../.tmp/xlayer-swap/', import.meta.url) });
