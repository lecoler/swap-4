import fs from 'node:fs';
import path from 'node:path';
import { getAddress } from 'viem';
import { base } from 'viem/chains';
import {
  validateInternalAnchorPrice,
} from '../../shared/validate-internal-anchor-price.mjs';

const root = process.cwd();
const rpcConfig = JSON.parse(
  fs.readFileSync(
    path.join(
      root,
      'src',
      'ecosystems',
      'evm',
      'config',
      'rpc-nodes.json',
    ),
    'utf8',
  ),
);
const endpoint = rpcConfig.chains?.['8453']?.httpNodes?.find(
  (node) => node.id === 'h8453-base-rpc' && !node.disabled,
);
if (!endpoint) throw new Error('enabled Base validation RPC is missing');

await validateInternalAnchorPrice({
  label: 'Base',
  chain: base,
  chainId: 8453,
  contractFile: path.join(root, 'ca', 'base', 'Handler.sol'),
  contractSourcePath: 'ca/base/Handler.sol',
  reportFile: path.join(
    root,
    '.tmp',
    'base-handler-internal-anchor-latest.json',
  ),
  rpcUrl: endpoint.url,
  // Base official WETH predeploy:
  // https://docs.base.org/base-chain/network-information/base-contracts
  wrappedNative: getAddress(
    '0x4200000000000000000000000000000000000006',
  ),
  // Chainlink ETH/USD on Base:
  // https://data.chain.link/feeds/base/base/eth-usd
  oracle: getAddress('0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70'),
  maxOracleStaleSeconds: 1200,
  // Chainlink Base Sequencer Uptime Feed:
  // https://docs.chain.link/data-feeds/l2-sequencer-feeds
  sequencerFeed: getAddress(
    '0xBCF85224fc0756B9Fa45aA7892530B47e10b6433',
  ),
  // Current RouteFi deployment supplied and confirmed by the user.
  quoteEngine: getAddress('0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1'),
  // State-override-only validation addresses; never used as deployments.
  testHandler: getAddress('0x1000000000000000000000000000000000008453'),
  testQuoteEngine: getAddress(
    '0x2000000000000000000000000000000000008453',
  ),
  emptyCodeAddress: getAddress(
    '0x3000000000000000000000000000000000008453',
  ),
  fallbackToken: getAddress(
    '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  ),
  samples: [
    {
      label: 'USDC',
      token: getAddress(
        '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      ),
    },
    {
      label: 'EURC',
      token: getAddress(
        '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
      ),
    },
  ],
});
