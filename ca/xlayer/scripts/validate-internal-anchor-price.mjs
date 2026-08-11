import path from 'node:path';
import { getAddress } from 'viem';
import {
  validateInternalAnchorPrice,
} from '../../shared/validate-internal-anchor-price.mjs';
import { xLayer } from './xlayer-chain.mjs';

const root = process.cwd();
const ankrRpcUrl = process.env.XLAYER_ANKR_RPC_URL?.trim();
if (!ankrRpcUrl) {
  throw new Error('XLAYER_ANKR_RPC_URL is required for independent RPC validation');
}
const endpoints = [
  {
    id: 'ankr',
    url: ankrRpcUrl,
  },
  {
    id: 'official',
    url: 'https://rpc.xlayer.tech',
  },
];
const validationConfig = {
  label: 'X Layer',
  chain: xLayer,
  chainId: 196,
  wrappedNative: getAddress(
    '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
  ),
  contractFile: path.join(root, 'ca', 'xlayer', 'Handler.sol'),
  contractSourcePath: 'ca/xlayer/Handler.sol',
  oracle: getAddress('0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE'),
  maxOracleStaleSeconds: 86400,
  sequencerFeed: getAddress(
    '0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9',
  ),
  quoteEngine: getAddress('0x0Cbc299fa9Df8A955119484dDCcDaA8139662A59'),
  // State-override-only validation addresses; never used as deployments.
  testHandler: getAddress('0x1000000000000000000000000000000000000196'),
  testQuoteEngine: getAddress(
    '0x2000000000000000000000000000000000000196',
  ),
  emptyCodeAddress: getAddress(
    '0x3000000000000000000000000000000000000196',
  ),
  fallbackToken: getAddress(
    '0x74b7F16337b8972027F6196A17a631aC6dE26d22',
  ),
  samples: [
    {
      label: 'USDC',
      token: getAddress(
        '0x74b7F16337b8972027F6196A17a631aC6dE26d22',
      ),
    },
    {
      label: 'WETH',
      token: getAddress(
        '0x5A77f1443D16ee5761d310e38b62f77f726bC71c',
      ),
    },
  ],
};

for (const endpoint of endpoints) {
  await validateInternalAnchorPrice({
    ...validationConfig,
    label: `X Layer (${endpoint.id})`,
    rpcUrl: endpoint.url,
    reportFile: path.join(
      root,
      '.tmp',
      `xlayer-handler-internal-anchor-${endpoint.id}-latest.json`,
    ),
  });
}
