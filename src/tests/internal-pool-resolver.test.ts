import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../config/chains';
import { createDefaultQuoteSourceRegistry } from '../quotes/default-quote-source-registry';
import { INTERNAL_POOL_CONTRACTS } from '../quotes/internal/internal-pool-detector';
import { resolveInternalPool } from '../quotes/internal/internal-pool-resolver';
import type { QuoteRequestContext } from '../quotes/quote-source';
import { RouteFiClient } from '../routefi/client';
import type { Token } from '../routefi/types';

const readContractMock = vi.hoisted(() => vi.fn());

vi.mock('../quotes/internal/internal-public-client', () => ({
  createInternalPublicClient: () => ({
    readContract: readContractMock,
  }),
}));

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const candidateToken: Token = {
  chainId: 56,
  address: '0x10e99a830a5f763a3fa16c27569ac86809964444',
  symbol: 'FOUR',
  name: 'Four Token',
  decimals: 18,
};

function context(inputToken = candidateToken, outputToken = usdt): QuoteRequestContext {
  return {
    chainId: 56,
    inputToken,
    outputToken,
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 50,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: '7',
  };
}

describe('internal pool resolver', () => {
  beforeEach(() => {
    readContractMock.mockReset();
  });

  it('detects FourMeme by reading token owner from chain when backend metadata has no owner', async () => {
    readContractMock.mockResolvedValue(INTERNAL_POOL_CONTRACTS.fourmeme[56].owner);

    await expect(resolveInternalPool('fourmeme', context())).resolves.toEqual({
      kind: 'fourmeme',
      mainTokenAddress: candidateToken.address,
      raisedTokenAddress: usdt.address,
      isSell: true,
    });

    expect(readContractMock).toHaveBeenCalledWith(
      expect.objectContaining({
        address: candidateToken.address,
        functionName: 'owner',
      }),
    );
  });

  it('keeps normal raised-token pairs on RouteFi when owner does not match internal contracts', async () => {
    readContractMock.mockResolvedValue('0x1111111111111111111111111111111111111111');
    const registry = createDefaultQuoteSourceRegistry(new RouteFiClient('https://api.example.com'));
    const normalCandidate: Token = {
      ...candidateToken,
      address: '0x3333333333333333333333333333333333333333',
      symbol: 'AAA',
    };

    await expect(registry.select(context(normalCandidate, usdt))).resolves.toMatchObject({ id: 'routefi' });
  });

  it('does not query owner when neither side is an internal raised token candidate', async () => {
    const normalToken: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'AAA',
      decimals: 18,
    };
    const registry = createDefaultQuoteSourceRegistry(new RouteFiClient('https://api.example.com'));

    await expect(registry.select(context(candidateToken, normalToken))).resolves.toMatchObject({ id: 'routefi' });
    expect(readContractMock).not.toHaveBeenCalled();
  });

  it('uses the same owner detection for native raised-token pairs', async () => {
    readContractMock.mockResolvedValue(INTERNAL_POOL_CONTRACTS.flap[56].owner);
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    const flapToken: Token = {
      chainId: 56,
      address: '0x4a7cae6e093e330881d8370bb370af8757fc7777',
      symbol: 'FLAP',
      decimals: 18,
    };

    await expect(resolveInternalPool('flap', context(bnb, flapToken))).resolves.toEqual({
      kind: 'flap',
      mainTokenAddress: flapToken.address,
      raisedTokenAddress: ZERO_ADDRESS,
      isSell: false,
    });
  });

  it('resolves the raised token that should replace the opposite side after internal detection', async () => {
    const correctionCandidate: Token = {
      ...candidateToken,
      address: '0x5555555555555555555555555555555555555555',
    };
    readContractMock
      .mockResolvedValueOnce(INTERNAL_POOL_CONTRACTS.fourmeme[56].owner)
      .mockResolvedValueOnce([
        correctionCandidate.address,
        usdt.address,
        0n,
        0n,
        100n,
        50n,
        0n,
        90n,
        10n,
        1n,
        0n,
        0n,
        0n,
      ]);
    const wrongToken: Token = {
      chainId: 56,
      address: '0x4444444444444444444444444444444444444444',
      symbol: 'WRONG',
      decimals: 18,
    };
    const { resolveInternalPairCorrection } = await import('../quotes/internal/internal-pool-resolver');

    await expect(resolveInternalPairCorrection(context(correctionCandidate, wrongToken))).resolves.toMatchObject({
      kind: 'fourmeme',
      mainSide: 'input',
      raisedTokenAddress: usdt.address,
    });
  });

  it('uses cached owner metadata when correcting an internal pair', async () => {
    const metadataCandidate: Token = {
      ...candidateToken,
      address: '0x6666666666666666666666666666666666666666',
      ownerAddress: INTERNAL_POOL_CONTRACTS.fourmeme[56].owner,
    };
    readContractMock.mockResolvedValueOnce([
      metadataCandidate.address,
      usdt.address,
      0n,
      0n,
      100n,
      50n,
      0n,
      90n,
      10n,
      1n,
      0n,
      0n,
      0n,
    ]);
    const wrongToken: Token = {
      chainId: 56,
      address: '0x4444444444444444444444444444444444444444',
      symbol: 'WRONG',
      decimals: 18,
    };
    const { resolveInternalPairCorrection } = await import('../quotes/internal/internal-pool-resolver');

    await expect(resolveInternalPairCorrection(context(metadataCandidate, wrongToken))).resolves.toMatchObject({
      kind: 'fourmeme',
      mainSide: 'input',
      raisedTokenAddress: usdt.address,
    });
    expect(readContractMock).toHaveBeenCalledOnce();
    expect(readContractMock).toHaveBeenCalledWith(expect.objectContaining({ functionName: '_tokenInfos' }));
  });
});
