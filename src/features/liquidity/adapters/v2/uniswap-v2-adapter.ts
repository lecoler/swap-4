import { getLiquidityDexConfig } from '../../config/dex-config';
import { V2LiquidityAdapter } from './v2-adapter-base';

export function createUniswapV2Adapter(chainId = 1): V2LiquidityAdapter {
  const config = getLiquidityDexConfig(chainId, 'uniswap-v2');
  if (!config) throw new Error(`Uniswap V2 liquidity config is missing for chain ${chainId}`);
  return new V2LiquidityAdapter({ config });
}

export const uniswapV2Adapter = createUniswapV2Adapter(1);
