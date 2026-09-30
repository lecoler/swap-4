import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import type { Boundary, Pool } from '../../types';
import { ROBINHOOD_AGGREGATOR_SOURCES } from './sources';

// STANDARD enforces a transient transfer budget authorized by its canonical
// TaxHook. Other pools can quote but cannot settle while its venue gate is on.
// Verified source: robinhoodchain.blockscout.com/address/0x88ad8ddf1e3898412146a534538d418c6f8a9062?tab=contract
const standard = '0x88ad8ddf1e3898412146a534538d418c6f8a9062';
export const ROBINHOOD_REQUIRED_POOLS: Readonly<Record<string, Pool>> = {
  [standard]: {
    protocol: 2,
    source: ROBINHOOD_AGGREGATOR_SOURCES.v4Sources[0].manager,
    reader: ROBINHOOD_AGGREGATOR_SOURCES.v4Sources[0].stateView,
    pool: ZERO_ADDRESS,
    key: { currency0: ZERO_ADDRESS, currency1: standard, fee: 10000, tickSpacing: 200,
      hooks: '0xf1ee073811b14359d850825e48d200483200edcd' },
    sourceIndex: 0n,
  },
};

export function robinhoodRequiredBoundaries(tokenIn: Address, tokenOut: Address): { first?: Boundary; last?: Boundary } {
  function boundary(token: Address, sell: boolean): Boundary | undefined {
    const pool = ROBINHOOD_REQUIRED_POOLS[token.toLowerCase()];
    if (!pool) return undefined;
    const paired = pool.key.currency0.toLowerCase() === token.toLowerCase() ? pool.key.currency1 : pool.key.currency0;
    return { enabled: true, internalMarket: false, tokenIn: sell ? token : paired,
      tokenOut: sell ? paired : token, pool, adapter: ZERO_ADDRESS, data: '0x' };
  }
  return { first: boundary(tokenIn, true), last: boundary(tokenOut, false) };
}
