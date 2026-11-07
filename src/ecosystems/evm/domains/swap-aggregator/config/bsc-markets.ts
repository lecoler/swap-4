import { encodeAbiParameters, parseAbiParameters } from 'viem';
import { BSC_WBNB_ADDRESS } from '../../../config/chain-addresses';
import type { MarketConfig, MarketDeployment, MarketSource } from '../market-types';

const USDT = '0x55d398326f99059ff775485246999027b3197955';

export function createBscMarketConfig(deployment: MarketDeployment, configurableGenius = false): MarketConfig {
  const c = deployment.contracts;
  if (!c.FourMemeReader || !c.OpenFourReader || !c.FlapReader || !c.CheeseReader) throw new Error('MARKET_READERS_REQUIRED');
  const sources: MarketSource[] = [
    { reader: c.FourMemeReader, version: 1, registry: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
      config: encodeAbiParameters(parseAbiParameters('(address,address)'), [['0xec4549cadce5da21df6e6422d448034b5233bfbc', '0x5c952063c7fc8610ffdb798152d69f0b9550762b']]) },
    { reader: c.OpenFourReader, version: 1, registry: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3',
      config: encodeAbiParameters(parseAbiParameters('(address,address)'), [['0x97da82f56fef1a0b974587a48135fa9da2a4e905', BSC_WBNB_ADDRESS]]) },
    { reader: c.FlapReader, version: 1, registry: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
      config: encodeAbiParameters(parseAbiParameters('(uint8,address,address,address)'), [[8, '0xca143ce32fe78f1f7019d7d551a6402fc5350c73', BSC_WBNB_ADDRESS, '0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865']]) },
    { reader: c.CheeseReader, version: 1, registry: '0xd9cce715619fa9082d21375b6b37a3a0d99138f4', config: '0x' },
  ];
  if (c.GeniusReader && c.GeniusCurveAdapter) sources.push(...[
    ['0x37ee8aee29c5efd3c1a7eda6df3f510779928a37', '0x8e6f8ebbd62b60085b703c40b460dae802edc51b'],
    ['0x78eae9537c0ef90dfe9b7ae964682fe8138afe31', '0xff17f41c5efd6cce944af0912f300097d62df5c9'],
  ].map(([registry, hook]) => ({ reader: c.GeniusReader!, version: 1, registry: registry as `0x${string}`,
    config: encodeAbiParameters(parseAbiParameters('address,address'), ['0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b', hook as `0x${string}`]) })));
  if (configurableGenius && c.GeniusReader && c.GeniusCurveAdapter) sources.push({ reader: c.GeniusReader, version: 1,
    registry: '0x52609d5dc0f34b4d077dc6f568b17beb0878ab67',
    config: encodeAbiParameters(parseAbiParameters('address,address,uint8'),
      ['0xa0ffb9c1ce1fe56963b0321b32e7a0302114058b', '0x2c908012aba847735b6f43654265b02e3d37d74a', 5]) });
  return { deployment, sources, priceBases: [BSC_WBNB_ADDRESS, USDT], priceSources: { markets: sources, wrappedNative: BSC_WBNB_ADDRESS, nativeDecimals: 18,
    // Chainlink BNB Chain USDT/USD proxy; official heartbeat is 900 seconds.
    // Keep a bounded staleness window, and do not assume a stablecoin is exactly $1.
    anchors: [{ token: BSC_WBNB_ADDRESS, oracle: '0x0567f2323251f0aab15c8dfb1967e4e8a7d42aee', maxAge: 86400n },
      { token: USDT, oracle: '0xb97ad0e74fa7d920791e90258a6e2085088b4320', maxAge: 1800n }], anchorsPath: [] } };
}
