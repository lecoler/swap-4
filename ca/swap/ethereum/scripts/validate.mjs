import { validateSources } from '../../shared/validate-sources.mjs';
const ZERO = '0x0000000000000000000000000000000000000000';
  const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  const samples = [
    ['ETH-USDC', ZERO, USDC],
    ['USDC-UNI', USDC, '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984'],
    ['USDT-WBTC', '0xdac17f958d2ee523a2206206994597c13d831ec7', '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599'],
    ['USDC-cold', USDC, '0x2ce17d91b9fcdd59bb26a3f4f835d3640881eb18'],
  ];
await validateSources({ chainId: 1, slug: 'ethereum', samples, directory: new URL('../../../../.tmp/ethereum-subgraph/', import.meta.url) });
