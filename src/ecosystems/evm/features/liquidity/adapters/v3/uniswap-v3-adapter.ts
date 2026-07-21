import { getLiquidityDexConfig } from '../../config/dex-config';
import { V3LiquidityAdapter } from './v3-adapter-base';

export function createUniswapV3Adapter(chainId = 56): V3LiquidityAdapter {
  const config = getLiquidityDexConfig(chainId, 'uniswap-v3');
  if (!config) throw new Error(`Uniswap V3 liquidity config is missing for chain ${chainId}`);
  return new V3LiquidityAdapter({ config });
}

export const uniswapV3Adapter = createUniswapV3Adapter();
