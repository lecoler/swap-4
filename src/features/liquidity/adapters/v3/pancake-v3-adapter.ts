import { getLiquidityDexConfig } from '../../config/dex-config';
import { V3LiquidityAdapter } from './v3-adapter-base';

const config = getLiquidityDexConfig(56, 'pancake-v3');
if (!config) throw new Error('PancakeSwap V3 liquidity config is missing');

export const pancakeV3Adapter = new V3LiquidityAdapter({ config });
