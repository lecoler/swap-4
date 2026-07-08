import { getLiquidityDexConfig } from '../../config/dex-config';
import { V2LiquidityAdapter } from './v2-adapter-base';

const config = getLiquidityDexConfig(56, 'fstswap-v2');
if (!config) throw new Error('FSTSwap V2 liquidity config is missing');

export const fstswapV2Adapter = new V2LiquidityAdapter({ config });
