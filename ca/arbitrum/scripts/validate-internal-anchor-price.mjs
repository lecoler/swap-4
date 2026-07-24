import path from 'node:path';
import { getAddress } from 'viem';
import { arbitrum } from 'viem/chains';
import {
  validateInternalAnchorPrice,
} from '../../shared/validate-internal-anchor-price.mjs';

const root = process.cwd();
const endpoints = [
  {
    id: 'publicnode',
    url: 'https://arbitrum-one-rpc.publicnode.com',
  },
  {
    id: 'official',
    url: 'https://arb1.arbitrum.io/rpc',
  },
];
const validationConfig = {
  label: 'Arbitrum One',
  chain: arbitrum,
  chainId: 42161,
  contractFile: path.join(root, 'ca', 'arbitrum', 'Handler.sol'),
  contractSourcePath: 'ca/arbitrum/Handler.sol',
  // WETH on Arbitrum One:
  // https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments
  wrappedNative: getAddress(
    '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
  ),
  // Chainlink ETH/USD on Arbitrum One:
  // https://data.chain.link/feeds/arbitrum/mainnet/eth-usd
  oracle: getAddress('0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612'),
  maxOracleStaleSeconds: 3600,
  // Chainlink Arbitrum One Sequencer Uptime Feed:
  // https://docs.chain.link/data-feeds/l2-sequencer-feeds
  sequencerFeed: getAddress(
    '0xFdB631F5EE196F0ed6FAa767959853A9F217697D',
  ),
  // User-provided RouteFi deployment verified on Arbitrum One:
  // https://arbiscan.io/address/0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c
  quoteEngine: getAddress('0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c'),
  // State-override-only validation addresses; never used as deployments.
  testHandler: getAddress('0x1000000000000000000000000000000000042161'),
  testQuoteEngine: getAddress(
    '0x2000000000000000000000000000000000042161',
  ),
  emptyCodeAddress: getAddress(
    '0x3000000000000000000000000000000000042161',
  ),
  fallbackToken: getAddress(
    '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  ),
  samples: [
    {
      label: 'USDC',
      token: getAddress(
        '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      ),
    },
    {
      label: 'USD₮0',
      token: getAddress(
        '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
      ),
    },
    {
      label: 'DAI',
      token: getAddress(
        '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1',
      ),
    },
  ],
};

for (const endpoint of endpoints) {
  await validateInternalAnchorPrice({
    ...validationConfig,
    label: `Arbitrum One (${endpoint.id})`,
    rpcUrl: endpoint.url,
    reportFile: path.join(
      root,
      '.tmp',
      `arbitrum-handler-internal-anchor-${endpoint.id}-latest.json`,
    ),
  });
}
