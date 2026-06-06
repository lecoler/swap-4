import { getLiquidityDexConfig } from '../../config/dex-config';
import { UniswapV4Adapter } from './uniswap-v4-adapter';

export function createUniswapV4Adapter(chainId = 1): UniswapV4Adapter {
  const config = getLiquidityDexConfig(chainId, 'uniswap-v4');
  if (!config) throw new Error(`Missing Uniswap V4 liquidity config for chain ${chainId}`);
  return new UniswapV4Adapter({ config });
}

export const uniswapV4Adapter = createUniswapV4Adapter(1);
