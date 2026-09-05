import '../fixtures/legacy-evm-engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { createDefaultQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/default-quote-source-registry';
import { resolveInternalPool } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-resolver';
import { buildInternalPoolSessionKey } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import type { HandlerPoolKind } from '../../src/ecosystems/evm/domains/handler/handler-types';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const readContractMock = vi.hoisted(() => vi.fn());
const detectHandlerPoolTypesMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/internal-public-client', () => ({
  createInternalPublicClient: () => ({
    readContract: readContractMock,
  }),
}));

vi.mock('../../src/ecosystems/evm/domains/handler/handler-pool-types', () => ({
  detectHandlerPoolTypes: detectHandlerPoolTypesMock,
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
    feeConfigVersion: '8',
  };
}

function tokenInfo(token: string, raisedToken: string) {
  return [
    token,
    raisedToken,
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
  ] as const;
}

function flapInfo(quoteTokenAddress: string, nativeToQuoteSwapEnabled = false) {
  return {
    status: 1,
    reserve: 0n,
    circulatingSupply: 0n,
    price: 0n,
    tokenVersion: 8,
    r: 0n,
    h: 0n,
    k: 0n,
    dexSupplyThresh: 0n,
    quoteTokenAddress,
    nativeToQuoteSwapEnabled,
    extensionID: ZERO_ADDRESS,
    buyTaxRate: 0n,
    sellTaxRate: 0n,
    pool: ZERO_ADDRESS,
    progress: 0n,
    lpFeeProfile: 0,
    dexId: 0,
  };
}

function cheesePool(token: string, quoteToken: string, state = 0) {
  return {
    index: 1n,
    owner: '0x1111111111111111111111111111111111111111',
    token,
    quoteToken,
    fundManager: '0x2222222222222222222222222222222222222222',
    router: '0x3333333333333333333333333333333333333333',
    initialBase: 1n,
    initialQuote: 1n,
    totalSellingBase: 1n,
    reserveBase: 1n,
    reserveQuote: 1n,
    state,
    listedAt: 1n,
    tokenType: 0,
    vault: ZERO_ADDRESS,
    vaultFactory: ZERO_ADDRESS,
    poolDetails: '',
  };
}

function mockHandlerKinds(kinds: Record<string, HandlerPoolKind>) {
  detectHandlerPoolTypesMock.mockResolvedValue(
    Object.fromEntries(Object.entries(kinds).map(([address, kind]) => [address.toLowerCase(), kind])),
  );
}

describe('internal pool resolver', () => {
  beforeEach(() => {
    readContractMock.mockReset();
    detectHandlerPoolTypesMock.mockReset();
  });

  it('detects FourMeme from Handler and validates the raised token from chain state', async () => {
    mockHandlerKinds({
      [candidateToken.address]: 'fourmeme',
      [usdt.address]: 'routefi',
    });
    readContractMock.mockResolvedValue(tokenInfo(candidateToken.address, usdt.address));

    await expect(resolveInternalPool('fourmeme', context())).resolves.toEqual({
      kind: 'fourmeme',
      mainTokenAddress: candidateToken.address,
      raisedTokenAddress: usdt.address,
      isSell: true,
    });

    expect(detectHandlerPoolTypesMock).toHaveBeenCalledWith({
      chainId: 56,
      tokens: [candidateToken.address],
    });
    expect(readContractMock).toHaveBeenCalledWith(expect.objectContaining({ functionName: '_tokenInfos' }));
    expect(readContractMock).not.toHaveBeenCalledWith(expect.objectContaining({ functionName: 'owner' }));
  });

  it('keeps normal pairs on RouteFi when Handler reports no internal pool', async () => {
    mockHandlerKinds({
      [candidateToken.address]: 'routefi',
      [usdt.address]: 'routefi',
    });
    const registry = createDefaultQuoteSourceRegistry();

    await expect(registry.select(context())).resolves.toMatchObject({ id: 'routefi' });
    expect(readContractMock).not.toHaveBeenCalled();
  });

  it('does not keep a TTL cache for internal pool detection results', async () => {
    mockHandlerKinds({
      [candidateToken.address]: 'routefi',
      [usdt.address]: 'routefi',
    });

    await expect(resolveInternalPool('fourmeme', context())).resolves.toBeUndefined();
    expect(detectHandlerPoolTypesMock).toHaveBeenCalledTimes(1);

    detectHandlerPoolTypesMock.mockReset();
    mockHandlerKinds({
      [candidateToken.address]: 'fourmeme',
      [usdt.address]: 'routefi',
    });
    readContractMock.mockResolvedValue(tokenInfo(candidateToken.address, usdt.address));

    await expect(resolveInternalPool('fourmeme', context())).resolves.toEqual({
      kind: 'fourmeme',
      mainTokenAddress: candidateToken.address,
      raisedTokenAddress: usdt.address,
      isSell: true,
    });
    expect(detectHandlerPoolTypesMock).toHaveBeenCalledTimes(1);
  });

  it('does not support an internal quote when the selected quote token mismatches the real raised token', async () => {
    const wrongToken: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'WRONG',
      decimals: 18,
    };
    mockHandlerKinds({
      [candidateToken.address]: 'fourmeme',
      [wrongToken.address]: 'routefi',
    });
    readContractMock.mockResolvedValue(tokenInfo(candidateToken.address, usdt.address));
    const registry = createDefaultQuoteSourceRegistry();

    await expect(resolveInternalPool('fourmeme', context(candidateToken, wrongToken))).resolves.toBeUndefined();
    await expect(registry.select(context(candidateToken, wrongToken))).resolves.toBeUndefined();
  });

  it('uses Handler detection for native raised-token pairs', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    const flapToken: Token = {
      chainId: 56,
      address: '0x4a7cae6e093e330881d8370bb370af8757fc7777',
      symbol: 'FLAP',
      decimals: 18,
    };
    mockHandlerKinds({
      [bnb.address]: 'routefi',
      [flapToken.address]: 'flap',
    });
    readContractMock.mockResolvedValue(flapInfo(wbnb.address));

    await expect(resolveInternalPool('flap', context(bnb, flapToken))).resolves.toEqual({
      kind: 'flap',
      mainTokenAddress: flapToken.address,
      raisedTokenAddress: wbnb.address,
      isSell: false,
    });
  });

  it('does not match BNB to a FourMeme non-native raised-token pool', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436';
    mockHandlerKinds({
      [bnb.address]: 'routefi',
      [candidateToken.address]: 'fourmeme',
    });
    readContractMock.mockResolvedValue(tokenInfo(candidateToken.address, raisedTokenAddress));

    await expect(resolveInternalPool('fourmeme', context(bnb, candidateToken))).resolves.toBeUndefined();
  });

  it('matches a FourMeme ERC20 raised-token pool after an explicit BNB selection', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436';
    mockHandlerKinds({
      [candidateToken.address]: 'fourmeme',
    });
    readContractMock.mockResolvedValue(tokenInfo(candidateToken.address, raisedTokenAddress));
    const request = context(bnb, candidateToken);

    await expect(resolveInternalPool('fourmeme', {
      ...request,
      internalIntent: {
        kind: 'fourmeme',
        mainTokenAddress: candidateToken.address,
        actualRaisedTokenAddress: raisedTokenAddress,
        settlementPreference: 'native',
        direction: 'buy',
        executionRoute: 'fourmeme-native-bridge',
        sessionKey: buildInternalPoolSessionKey({
          chainId: 56,
          kind: 'fourmeme',
          mainTokenAddress: candidateToken.address,
        }),
        capabilityRevision: 'current',
      },
    })).resolves.toEqual({
      kind: 'fourmeme',
      mainTokenAddress: candidateToken.address,
      raisedTokenAddress,
      isSell: false,
    });
  });

  it('does not match BNB to a Flap non-native raised-token pool even when Portal bridging is enabled', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    const flapToken: Token = {
      chainId: 56,
      address: '0xf2e5af875a262b50ed7724f3da903689239f7777',
      symbol: 'GPU',
      decimals: 18,
    };
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436';
    mockHandlerKinds({
      [bnb.address]: 'routefi',
      [flapToken.address]: 'flap',
    });
    readContractMock.mockResolvedValue(flapInfo(raisedTokenAddress, true));

    await expect(resolveInternalPool('flap', context(bnb, flapToken))).resolves.toBeUndefined();
  });

  it('matches a Flap ERC20 raised-token pool after an explicit BNB selection', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    const flapToken: Token = {
      chainId: 56,
      address: '0xf2e5af875a262b50ed7724f3da903689239f7777',
      symbol: 'GPU',
      decimals: 18,
    };
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436';
    mockHandlerKinds({
      [flapToken.address]: 'flap',
    });
    readContractMock.mockResolvedValue(flapInfo(raisedTokenAddress, true));
    const request = context(bnb, flapToken);

    await expect(resolveInternalPool('flap', {
      ...request,
      internalIntent: {
        kind: 'flap',
        mainTokenAddress: flapToken.address,
        actualRaisedTokenAddress: raisedTokenAddress,
        settlementPreference: 'native',
        direction: 'buy',
        executionRoute: 'flap-native-bridge',
        sessionKey: buildInternalPoolSessionKey({
          chainId: 56,
          kind: 'flap',
          mainTokenAddress: flapToken.address,
        }),
        capabilityRevision: 'current',
      },
    })).resolves.toEqual({
      kind: 'flap',
      mainTokenAddress: flapToken.address,
      raisedTokenAddress,
      isSell: false,
    });
  });

  it('detects OpenFour when input is the main token and quoteAsset matches output token', async () => {
    const openToken: Token = {
      ...candidateToken,
      address: '0x7777777777777777777777777777777777777777',
      symbol: 'OPEN',
    };
    mockHandlerKinds({
      [openToken.address]: 'openfour',
      [usdt.address]: 'routefi',
    });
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
    mockHandlerKinds({
      [bnb.address]: 'routefi',
      [openToken.address]: 'openfour',
    });
    mockOpenFourProbe(openToken.address, wbnb.address);

    await expect(resolveInternalPool('openfour', context(bnb, openToken))).resolves.toEqual({
      kind: 'openfour',
      mainTokenAddress: openToken.address,
      raisedTokenAddress: wbnb.address,
      isSell: false,
    });
  });

  it('does not detect OpenFour when tokenPhase is migrated or quoteAsset mismatches', async () => {
    const openToken: Token = {
      ...candidateToken,
      address: '0x9999999999999999999999999999999999999999',
      symbol: 'OPEN',
    };
    mockHandlerKinds({
      [openToken.address]: 'openfour',
      [usdt.address]: 'routefi',
    });
    mockOpenFourProbe(openToken.address, wbnb.address, 3);

    await expect(resolveInternalPool('openfour', context(openToken, usdt))).resolves.toBeUndefined();
  });

  it('detects an active Cheese pool with its exact native quote token', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    mockHandlerKinds({
      [candidateToken.address]: 'cheese',
    });
    readContractMock.mockResolvedValue(cheesePool(candidateToken.address, ZERO_ADDRESS));

    await expect(resolveInternalPool('cheese', context(bnb, candidateToken))).resolves.toEqual({
      kind: 'cheese',
      mainTokenAddress: candidateToken.address,
      raisedTokenAddress: ZERO_ADDRESS,
      isSell: false,
    });
    await expect(createDefaultQuoteSourceRegistry().select(context(bnb, candidateToken))).resolves.toMatchObject({
      id: 'cheese',
      name: 'Cheese',
    });
  });

  it('does not treat Cheese WBNB quote pools as native BNB', async () => {
    const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
    mockHandlerKinds({
      [candidateToken.address]: 'cheese',
    });
    readContractMock.mockResolvedValue(cheesePool(candidateToken.address, wbnb.address));

    await expect(resolveInternalPool('cheese', context(bnb, candidateToken))).resolves.toBeUndefined();
    await expect(resolveInternalPool('cheese', context(wbnb, candidateToken))).resolves.toEqual({
      kind: 'cheese',
      mainTokenAddress: candidateToken.address,
      raisedTokenAddress: wbnb.address,
      isSell: false,
    });
  });

  it('rejects a launched Cheese pool even if Handler input is stale', async () => {
    mockHandlerKinds({
      [candidateToken.address]: 'cheese',
    });
    readContractMock.mockResolvedValue(cheesePool(candidateToken.address, usdt.address, 1));

    await expect(resolveInternalPool('cheese', context(candidateToken, usdt))).resolves.toBeUndefined();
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
