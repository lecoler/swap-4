import { encodeAbiParameters, keccak256, parseAbiParameters } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../config/chains';
import {
  encodeV4HooksRegistration,
  encodeV4PoolKey,
  encodeV4PoolParameters,
  getUniswapV4PoolId,
  getPancakeInfinityPoolId,
  sortV4Currencies,
} from '../liquidity/math/pool-key';

const tokenA = '0x00000000000000000000000000000000000000aa';
const tokenB = '0x00000000000000000000000000000000000000bb';
const managerA = '0x1111111111111111111111111111111111111111';
const managerB = '0x2222222222222222222222222222222222222222';

describe('V4 PoolKey helpers', () => {
  it('sorts V4 currencies by address and normalizes checksums', () => {
    expect(sortV4Currencies(tokenB, tokenA)).toEqual([
      '0x00000000000000000000000000000000000000AA',
      '0x00000000000000000000000000000000000000bb',
    ]);
  });

  it('encodes Pancake Infinity hook registration as a 2-byte bitset', () => {
    expect(encodeV4HooksRegistration()).toBe('0x0000');
    expect(
      encodeV4HooksRegistration({
        beforeInitialize: true,
        afterSwap: true,
        afterDonate: true,
      }),
    ).toBe('0x0281');
  });

  it('encodes CL and Bin pool parameters into bytes32', () => {
    expect(encodeV4PoolParameters({ kind: 'CL', tickSpacing: 50 })).toBe(
      '0x0000000000000000000000000000000000000000000000000000000000320000',
    );
    expect(encodeV4PoolParameters({ kind: 'Bin', binStep: 100 })).toBe(
      '0x0000000000000000000000000000000000000000000000000000000000640000',
    );
  });

  it('builds a Pancake Infinity style encoded PoolKey', () => {
    expect(
      encodeV4PoolKey({
        currencyA: tokenB,
        currencyB: tokenA,
        poolManager: managerA,
        fee: 2500,
        parameters: { kind: 'CL', tickSpacing: 50 },
      }),
    ).toEqual({
      currency0: '0x00000000000000000000000000000000000000AA',
      currency1: '0x00000000000000000000000000000000000000bb',
      hooks: ZERO_ADDRESS,
      poolManager: managerA,
      fee: 2500,
      parameters: '0x0000000000000000000000000000000000000000000000000000000000320000',
    });
  });

  it('includes hooks, pool manager, fee, and parameters in Pancake Infinity pool id', () => {
    const poolId = getPancakeInfinityPoolId({
      currencyA: tokenA,
      currencyB: tokenB,
      hooks: '0x3333333333333333333333333333333333333333',
      poolManager: managerA,
      fee: 2500,
      parameters: { kind: 'CL', tickSpacing: 50, hooksRegistration: { afterSwap: true } },
    });
    const changedManagerPoolId = getPancakeInfinityPoolId({
      currencyA: tokenA,
      currencyB: tokenB,
      hooks: '0x3333333333333333333333333333333333333333',
      poolManager: managerB,
      fee: 2500,
      parameters: { kind: 'CL', tickSpacing: 50, hooksRegistration: { afterSwap: true } },
    });
    const manualPoolId = keccak256(
      encodeAbiParameters(parseAbiParameters('address, address, address, address, uint24, bytes32'), [
        '0x00000000000000000000000000000000000000AA',
        '0x00000000000000000000000000000000000000bb',
        '0x3333333333333333333333333333333333333333',
        managerA,
        2500,
        '0x0000000000000000000000000000000000000000000000000000000000320080',
      ]),
    );

    expect(poolId).toBe(manualPoolId);
    expect(changedManagerPoolId).not.toBe(poolId);
  });

  it('builds a Uniswap V4 pool id without pool manager or Pancake parameters', () => {
    const poolId = getUniswapV4PoolId({
      currencyA: tokenB,
      currencyB: tokenA,
      fee: 500,
      tickSpacing: 10,
      hooks: '0x3333333333333333333333333333333333333333',
    });
    const manualPoolId = keccak256(
      encodeAbiParameters(
        parseAbiParameters([
          'PoolKey poolKey',
          'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
        ]),
        [
          {
            currency0: '0x00000000000000000000000000000000000000AA',
            currency1: '0x00000000000000000000000000000000000000bb',
            fee: 500,
            tickSpacing: 10,
            hooks: '0x3333333333333333333333333333333333333333',
          },
        ],
      ),
    );

    expect(poolId).toBe(manualPoolId);
  });
});
