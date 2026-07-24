import path from 'node:path';
import { getAddress } from 'viem';
import { mainnet } from 'viem/chains';
import {
  validateInternalAnchorPrice,
} from '../../shared/validate-internal-anchor-price.mjs';

const root = process.cwd();

await validateInternalAnchorPrice({
  label: 'Ethereum',
  chain: mainnet,
  chainId: 1,
  contractFile: path.join(root, 'ca', 'ethereum', 'Handler.sol'),
  contractSourcePath: 'ca/ethereum/Handler.sol',
  reportFile: path.join(
    root,
    '.tmp',
    'ethereum-handler-internal-anchor-candidate-latest.json',
  ),
  rpcUrl: 'https://ethereum-rpc.publicnode.com',
  // WETH9 on Ethereum Mainnet:
  // https://docs.uniswap.org/contracts/v3/reference/deployments/ethereum-deployments
  wrappedNative: getAddress(
    '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  ),
  // Chainlink ETH/USD on Ethereum Mainnet:
  // https://data.chain.link/feeds/ethereum/mainnet/eth-usd
  oracle: getAddress('0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419'),
  maxOracleStaleSeconds: 3600,
  sequencerFeed: null,
  // Project RouteFi deployment, verified by the existing Ethereum gates.
  quoteEngine: getAddress('0xB36F785dbe03EcfBe9C23f5111C9dBE96930de09'),
  // State-override-only validation addresses; never used as deployments.
  testHandler: getAddress('0x1000000000000000000000000000000000000001'),
  testQuoteEngine: getAddress(
    '0x2000000000000000000000000000000000000001',
  ),
  emptyCodeAddress: getAddress(
    '0x3000000000000000000000000000000000000001',
  ),
  fallbackToken: getAddress(
    '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  ),
  samples: [
    {
      label: 'USDC',
      token: getAddress(
        '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      ),
    },
    {
      label: 'USDT',
      token: getAddress(
        '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      ),
    },
    {
      label: 'DAI',
      token: getAddress(
        '0x6B175474E89094C44Da98b954EedeAC495271d0F',
      ),
    },
  ],
});
