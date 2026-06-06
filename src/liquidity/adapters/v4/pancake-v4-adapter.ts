import { getLiquidityDexConfig } from '../../config/dex-config';
import { PancakeInfinityAdapter } from './pancake-infinity-adapter';

const config = getLiquidityDexConfig(56, 'pancake-v4');
if (!config) throw new Error('Missing Pancake Infinity liquidity config');

export const pancakeV4Adapter = new PancakeInfinityAdapter({ config });
