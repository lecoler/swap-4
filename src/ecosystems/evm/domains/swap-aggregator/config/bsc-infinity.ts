import { toHex, type Address } from 'viem';
import type { InfinityTemplate } from '../types';

// Official BSC deployments: pancakeswap/infinity-dynamic-fee-hook, script/config/bsc-mainnet.json.
// getHooksRegistrationBitmap() = 0xc2 for all three. PoolKey.fee is the dynamic flag, not the base LP fee.
export const BSC_INFINITY_DYNAMIC_HOOKS: readonly Address[] = [
  '0x32c59d556b16db81dfc32525efb3cb257f7e493d', // Base 0.05%
  '0x7136a877cf751ffc7e826f64b72b3ac41ccc15ec', // Base 0.1%
  '0x80daf0057f5a454e70eaecd6e5f6769f563f7ac3', // Base 0.3%
];
export const BSC_INFINITY_CL_TEMPLATES: readonly InfinityTemplate[] = BSC_INFINITY_DYNAMIC_HOOKS.flatMap((hooks) =>
  [1, 10, 50, 60, 200].map((spacing) => ({ hooks, fee: 0x800000, parameters: toHex(BigInt(spacing) << 16n | 0xc2n, { size: 32 }) })));
