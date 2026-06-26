import { getLiquidityDexConfig } from '../../config/dex-config';
import { V2LiquidityAdapter } from './v2-adapter-base';

const config = getLiquidityDexConfig(56, 'pancake-v2');
if (!config) throw new Error('PancakeSwap V2 liquidity config is missing');

export const pancakeV2Adapter = new V2LiquidityAdapter({ config });
