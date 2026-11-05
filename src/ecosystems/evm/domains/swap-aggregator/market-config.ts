import { XLAYER_MARKET_DEPLOYMENT } from './deployments/xlayer';
import { PGP_MARKET_DEPLOYMENT } from './deployments/pgp';
import { createPgpMarketConfig } from './config/pgp-markets';
import { createXlayerMarketConfig } from './config/xlayer-markets';
import { ARBITRUM_MARKET_DEPLOYMENT } from './deployments/arbitrum';
import { createArbitrumMarketConfig } from './config/arbitrum-markets';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { ROBINHOOD_MARKET_DEPLOYMENT } from './deployments/robinhood-markets';
import { robinhoodMarketSources } from './config/robinhood/markets';
import type { MarketConfig, MarketDeployment, PricePool } from './market-types';
import type { MarketReaders } from './config/robinhood/markets';
import { ETHEREUM_MARKET_DEPLOYMENT } from './deployments/ethereum';
import { createEthereumMarketConfig } from './config/ethereum-markets';
import { BASE_MARKET_DEPLOYMENT } from './deployments/base';
import { createBaseMarketConfig } from './config/base-markets';
import { BSC_MARKET_DEPLOYMENT } from './deployments/bsc';
import { BSC_GENIUS_DEPLOYMENT } from './deployments/bsc-genius';
import { createBscMarketConfig } from './config/bsc-markets';
import metricPrices from './deployments/metric-prices.json';
import { applyMarketAdapterConfig } from './adapter-config';

export function createRobinhoodMarketConfig(deployment: MarketDeployment): MarketConfig {
  const sources = robinhoodMarketSources(deployment.contracts as MarketReaders);
  const pool = (address: `0x${string}`): PricePool => ({ protocol: 2, factory: '0x1f7d7550b1b028f7571e69a784071f0205fd2efa', pool: address, manager: ZERO_ADDRESS, stateView: ZERO_ADDRESS,
    key: { currency0: ZERO_ADDRESS, currency1: ZERO_ADDRESS, fee: 0, tickSpacing: 0, hooks: ZERO_ADDRESS } });
  return { deployment, sources, priceBases: ['0x0bd7d308f8e1639fab988df18a8011f41eacad73', '0x5fc5360d0400a0fd4f2af552add042d716f1d168', '0xc0d6457c16cc70d6790dd43521c899c87ce02f35', '0x4a0e65a3eccec6dbe60ae065f2e7bb85fae35eea'], priceSources: { markets: sources, wrappedNative: '0x0bd7d308f8e1639fab988df18a8011f41eacad73', nativeDecimals: 18,
    anchors: [{ token: '0x0bd7d308f8e1639fab988df18a8011f41eacad73', oracle: '0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9', maxAge: 86400n }],
    anchorsPath: [pool('0x52e65b17fb6e5ba00ed806f37afcd2daa50271ca'), pool('0x107a7cb40d8665360ba10e59471af06150a50922'), pool('0xc61284332117c3fb23a2a56cceffd07f7af60029')],
  } };
}
let robinhood: MarketConfig | undefined;
let ethereum: MarketConfig | undefined;
let base: MarketConfig | undefined;
let bsc: MarketConfig | undefined;
let xlayer: MarketConfig | undefined;
let arbitrum: MarketConfig | undefined;
let pgp: MarketConfig | undefined;
function baseMarketConfig(chainId: number): MarketConfig | undefined {
  if (chainId === 860621 && PGP_MARKET_DEPLOYMENT) return pgp ??= createPgpMarketConfig(PGP_MARKET_DEPLOYMENT);
  if (chainId === 196 && XLAYER_MARKET_DEPLOYMENT) return xlayer ??= createXlayerMarketConfig(XLAYER_MARKET_DEPLOYMENT);
  if (chainId === 42161 && ARBITRUM_MARKET_DEPLOYMENT) return arbitrum ??= createArbitrumMarketConfig(ARBITRUM_MARKET_DEPLOYMENT);
  if (chainId === 56 && BSC_MARKET_DEPLOYMENT) {
    const extension = BSC_GENIUS_DEPLOYMENT;
    if (extension && extension.executor.toLowerCase() !== BSC_MARKET_DEPLOYMENT.executor.toLowerCase()) throw new Error('MARKET_EXECUTOR_MISMATCH');
    return bsc ??= createBscMarketConfig(extension ? { ...BSC_MARKET_DEPLOYMENT,
      revision: `${BSC_MARKET_DEPLOYMENT.revision}:${extension.revision}`, contracts: { ...BSC_MARKET_DEPLOYMENT.contracts, ...extension.contracts } } : BSC_MARKET_DEPLOYMENT);
  }
  if (chainId === 8453 && BASE_MARKET_DEPLOYMENT) return base ??= createBaseMarketConfig(BASE_MARKET_DEPLOYMENT);
  if (chainId === 1 && ETHEREUM_MARKET_DEPLOYMENT) return ethereum ??= createEthereumMarketConfig(ETHEREUM_MARKET_DEPLOYMENT);
  if (chainId !== 4663 || !ROBINHOOD_MARKET_DEPLOYMENT) return undefined;
  return robinhood ??= createRobinhoodMarketConfig(ROBINHOOD_MARKET_DEPLOYMENT);
}

export function getMarketConfig(chainId: number): MarketConfig | undefined {
  const config = getStaticMarketConfig(chainId);
  return config && applyMarketAdapterConfig(config);
}
export function getStaticMarketConfig(chainId: number): MarketConfig | undefined {
  const config = baseMarketConfig(chainId);
  const prices = (metricPrices as Partial<Record<number, { marketLens: string; classifier: string; address: `0x${string}`; revision: string }>>)[chainId];
  if (!config || !prices) return config;
  const { contracts } = config.deployment;
  if (prices.marketLens.toLowerCase() !== contracts.MarketLens.toLowerCase() || prices.classifier.toLowerCase() !== contracts.PoolClassifier.toLowerCase())
    throw new Error('METRIC_PRICE_LENS_BINDING');
  return { ...config, deployment: { ...config.deployment, revision: `${config.deployment.revision}:${prices.revision}`, metricPrices: true,
    contracts: { ...contracts, TokenPriceLens: prices.address } } };
}
