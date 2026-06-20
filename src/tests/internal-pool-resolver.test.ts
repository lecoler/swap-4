import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../config/chains';
import { createDefaultQuoteSourceRegistry } from '../quotes/default-quote-source-registry';
import { INTERNAL_POOL_CONTRACTS } from '../quotes/internal/internal-pool-detector';
import { resolveInternalPool } from '../quotes/internal/internal-pool-resolver';
import type { QuoteRequestContext } from '../quotes/quote-source';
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

const wbnb: Token = {
  chainId: 56,
  address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  symbol: 'WBNB',
  name: 'Wrapped BNB',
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
    const registry = createDefaultQuoteSourceRegistry();
    const normalCandidate: Token = {
      ...candidateToken,
      address: '0x3333333333333333333333333333333333333333',
      symbol: 'AAA',
    };

    await expect(registry.select(context(normalCandidate, usdt))).resolves.toMatchObject({ id: 'routefi' });
  });

  it('does not query Four/Flap owner and does not fall back to RouteFi for non-base token pairs', async () => {
    const normalToken: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'AAA',
      decimals: 18,
    };
    const registry = createDefaultQuoteSourceRegistry();

    await expect(registry.select(context(candidateToken, normalToken))).resolves.toBeUndefined();
    expect(readContractMock).not.toHaveBeenCalledWith(expect.objectContaining({ functionName: 'owner' }));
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

  it('detects OpenFour when input is the main token and quoteAsset matches output token', async () => {
    const openToken: Token = {
      ...candidateToken,
      address: '0x7777777777777777777777777777777777777777',
      symbol: 'OPEN',
    };
    mockOpenFourProbe(openToken.address, usdt.address);

    await expect(resolveInternalPool('openfour', context(openToken, usdt))).resolves.toEqual({
      kind: 'openfour',
      mainTokenAddress: openToken.address,
      raisedTokenAddress: usdt.address,
      isSell: true,
    });
  });

  it('detects OpenFour when output is the main token and WBNB quoteAsset is selected as native BNB', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    const openToken: Token = {
      ...candidateToken,
      address: '0x8888888888888888888888888888888888888888',
      symbol: 'OPEN',
    };
    mockOpenFourProbe(openToken.address, wbnb.address);

    await expect(resolveInternalPool('openfour', context(bnb, openToken))).resolves.toEqual({
      kind: 'openfour',
      mainTokenAddress: openToken.address,
      raisedTokenAddress: ZERO_ADDRESS,
      isSell: false,
    });
  });

  it('does not detect OpenFour when tokenPhase is migrated or quoteAsset mismatches', async () => {
    const openToken: Token = {
      ...candidateToken,
      address: '0x9999999999999999999999999999999999999999',
      symbol: 'OPEN',
    };
    mockOpenFourProbe(openToken.address, wbnb.address, 3);

    await expect(resolveInternalPool('openfour', context(openToken, usdt))).resolves.toBeUndefined();
  });

  it('resolves OpenFour quoteAsset as the token that should replace the opposite side', async () => {
    const openToken: Token = {
      ...candidateToken,
      address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      symbol: 'OPEN',
    };
    const wrongToken: Token = {
      chainId: 56,
      address: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      symbol: 'WRONG',
      decimals: 18,
    };
    mockOpenFourProbe(openToken.address, wbnb.address);
    const { resolveInternalPairCorrection } = await import('../quotes/internal/internal-pool-resolver');

    await expect(resolveInternalPairCorrection(context(openToken, wrongToken))).resolves.toMatchObject({
      kind: 'openfour',
      mainSide: 'input',
      raisedTokenAddress: ZERO_ADDRESS,
    });
  });
});

function openFourInfo(token: string, quoteAsset: string, exists = true) {
  return [
    1,
    '0x0000000000000000000000000000000000000001',
    1n,
    token,
    'Open Token',
    'OPEN',
    0n,
    0n,
    1000n,
    quoteAsset,
    '0x0000000000000000000000000000000000000002',
    '0x0000000000000000000000000000000000000003',
    '0x0000000000000000000000000000000000000004',
    '0x0000000000000000000000000000000000000005',
    '0x0000000000000000000000000000000000000006',
    '0x0000000000000000000000000000000000000007',
    1n,
    exists,
    false,
    false,
  ];
}

function mockOpenFourProbe(token: string, quoteAsset: string, phase = 2) {
  readContractMock.mockImplementation(({ functionName, args, address }: { functionName: string; args?: string[]; address?: string }) => {
    if (functionName === 'tokens') {
      return Promise.resolve(args?.[0]?.toLowerCase() === token.toLowerCase()
        ? openFourInfo(token, quoteAsset)
        : openFourInfo(args?.[0] ?? token, quoteAsset, false));
    }
    if (functionName === 'tokenPhase') {
      if (address?.toLowerCase() === token.toLowerCase()) return Promise.resolve(phase);
      return Promise.reject(new Error('not OpenFour token'));
    }
    return Promise.reject(new Error(`unexpected ${functionName}`));
  });
}
