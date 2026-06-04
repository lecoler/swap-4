import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../config/chains';
import { detectInternalPool, INTERNAL_POOL_CONTRACTS } from '../quotes/internal/internal-pool-detector';
import type { InternalPoolToken } from '../quotes/internal/internal-pool-types';

const usdt: InternalPoolToken = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const normalToken: InternalPoolToken = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'AAA',
  name: 'Normal Token',
  decimals: 18,
};

describe('internal pool detector', () => {
  it('does not mark a normal token pair as internal just because USDT is involved', () => {
    expect(
      detectInternalPool({
        chainId: 56,
        inputToken: normalToken,
        outputToken: usdt,
      }),
    ).toBeUndefined();
  });

  it('detects FourMeme when the main token owner matches the FourMeme contract', () => {
    const fourToken: InternalPoolToken = {
      ...normalToken,
      ownerAddress: INTERNAL_POOL_CONTRACTS.fourmeme[56].owner,
    };

    expect(
      detectInternalPool({
        chainId: 56,
        inputToken: fourToken,
        outputToken: usdt,
      }),
    ).toEqual({
      kind: 'fourmeme',
      mainTokenAddress: fourToken.address,
      raisedTokenAddress: usdt.address,
      isSell: true,
    });
  });

  it('detects Flap when the selected token carries Flap metadata', () => {
    const flapToken: InternalPoolToken = {
      ...normalToken,
      internalPoolKind: 'flap',
    };

    expect(
      detectInternalPool({
        chainId: 56,
        inputToken: { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 18 },
        outputToken: flapToken,
      }),
    ).toEqual({
      kind: 'flap',
      mainTokenAddress: flapToken.address,
      raisedTokenAddress: ZERO_ADDRESS,
      isSell: false,
    });
  });

  it('does not detect internal pools outside BSC', () => {
    expect(
      detectInternalPool({
        chainId: 1,
        inputToken: { ...normalToken, chainId: 1, ownerAddress: INTERNAL_POOL_CONTRACTS.fourmeme[56].owner },
        outputToken: { ...usdt, chainId: 1 },
      }),
    ).toBeUndefined();
  });
});
