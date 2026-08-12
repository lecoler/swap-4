import path from 'node:path';
import { getAddress } from 'viem';
import {
  validateInternalAnchorPrice,
} from '../../shared/validate-internal-anchor-price.mjs';
import { robinhood } from './robinhood-chain.mjs';

const root = process.cwd();

await validateInternalAnchorPrice({
  label: 'Robinhood',
  chain: robinhood,
  chainId: 4663,
  contractFile: path.join(root, 'ca', 'robinhood', 'Handler.sol'),
  contractSourcePath: 'ca/robinhood/Handler.sol',
  reportFile: path.join(
    root,
    '.tmp',
    'robinhood-handler-internal-anchor-latest.json',
  ),
  priceFunctionName: 'getTokenPricesV2',
  priceFormat: 'scientific-v2',
  rpcUrl: 'https://rpc.mainnet.chain.robinhood.com',
  // Robinhood Chain canonical WETH:
  // https://docs.robinhood.com/chain/contracts/
  wrappedNative: getAddress(
    '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',
  ),
  // Chainlink ETH/USD listed for Robinhood Mainnet:
  // https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json
  oracle: getAddress('0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9'),
  maxOracleStaleSeconds: 86400,
  sequencerFeed: null,
  // Robinhood-only project RouteFi deployment.
  quoteEngine: getAddress('0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433'),
  // State-override-only validation addresses; never used as deployments.
  testHandler: getAddress('0x1000000000000000000000000000000000001237'),
  testQuoteEngine: getAddress(
    '0x2000000000000000000000000000000000001237',
  ),
  emptyCodeAddress: getAddress(
    '0x3000000000000000000000000000000000001237',
  ),
  fallbackToken: getAddress(
    '0xF8BC08092C06dB6148114DCf82AF881F1085f92b',
  ),
  samples: [
    {
      label: '0-decimal ultra-low-price Monkey token',
      // User-provided regression sample, verified as an ERC-20 with
      // decimals=0 on Robinhood Blockscout:
      // https://robinhoodchain.blockscout.com/address/0x8156EDd920Be55E364B49Cb95d2b3327d16bEF60
      token: getAddress(
        '0x8156EDd920Be55E364B49Cb95d2b3327d16bEF60',
      ),
    },
    {
      label: 'V2 regression token',
      token: getAddress(
        '0xF8BC08092C06dB6148114DCf82AF881F1085f92b',
      ),
    },
    {
      label: 'V3 regression token',
      token: getAddress(
        '0xc6911796042b15d7Fa4F6CDe69e245DdCd3d9c31',
      ),
    },
    {
      label: 'V4 LEVCAT token',
      // User-provided V4 sample, verified on Robinhood Blockscout:
      // https://robinhoodchain.blockscout.com/address/0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc
      token: getAddress(
        '0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc',
      ),
    },
    {
      label: 'USDG',
      token: getAddress(
        '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
      ),
    },
  ],
});
