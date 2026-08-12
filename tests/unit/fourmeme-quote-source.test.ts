import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { clearHandlerPoolTypeCache } from '../../src/ecosystems/evm/domains/handler/handler-pool-types';
import { FourMemeQuoteSource } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-quote-source';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';
import {
  QuoteUnsupportedError,
  type QuoteRequestContext,
  type QuoteSource,
} from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const readContractMock = vi.hoisted(() => vi.fn());
const multicallMock = vi.hoisted(() => vi.fn());
const handlerReadContractMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/handler/handler-client', () => ({
  createHandlerPublicClient: () => ({
    readContract: handlerReadContractMock,
  }),
}));

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/internal-public-client', () => ({
  createInternalPublicClient: () => ({
    readContract: readContractMock,
    multicall: multicallMock,
  }),
}));

const fourToken = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'FOUR',
  name: 'Four Token',
  decimals: 18,
} as Token;

const bnb: Token = {
  chainId: 56,
  address: ZERO_ADDRESS,
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

function fourContext(overrides: Partial<QuoteRequestContext> = {}): QuoteRequestContext {
  return {
    chainId: 56,
    inputToken: fourToken,
    outputToken: usdt,
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 50,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: '8',
    ...overrides,
  };
}

describe('FourMemeQuoteSource', () => {
  beforeEach(() => {
    clearHandlerPoolTypeCache();
    readContractMock.mockReset();
    multicallMock.mockReset();
    handlerReadContractMock.mockReset();
    handlerReadContractMock.mockResolvedValue([1n, 0n]);
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === '_tokenInfos') {
        return [ZERO_ADDRESS, usdt.address, 1n, 0n, 1000n, 0n, 0n, 500n, 0n, 0n, 0n, 0n, 0n];
      }
      throw new Error(`unexpected ${functionName}`);
    });
  });

  it('supports only detected FourMeme internal pools', async () => {
    await expect(new FourMemeQuoteSource().supports(fourContext())).resolves.toBe(true);
  });

  it('keeps FourMeme ahead of RouteFi when the pair is internal', async () => {
    const routefi: QuoteSource = {
      id: 'routefi',
      name: 'RouteFi',
      priority: 10,
      supports: () => true,
      quote: async () => {
        throw new Error('not used');
      },
    };
    const registry = createQuoteSourceRegistry([
      () => routefi,
      () => new FourMemeQuoteSource(),
    ]);

    await expect(registry.select(fourContext())).resolves.toMatchObject({ id: 'fourmeme' });
  });

  it('quotes FourMeme exact-output buys with max pay amount', async () => {
    const requestedAmountOut = 300n * 10n ** 18n;
    const requiredInput = 1n * 10n ** 18n;
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === '_tokenInfos') {
        return [ZERO_ADDRESS, ZERO_ADDRESS, 1n, 0n, 1000n, 0n, 0n, 500n, 0n, 0n, 0n, 0n, 0n];
      }
      throw new Error(`unexpected ${functionName}`);
    });
    multicallMock.mockResolvedValueOnce([
      [ZERO_ADDRESS, ZERO_ADDRESS, 1n, 0n, 1000n, 0n, 0n, 500n, 0n, 0n, 0n, 0n, 0n],
      [ZERO_ADDRESS, ZERO_ADDRESS, requestedAmountOut, requiredInput, 0n, requiredInput, 0n, requiredInput],
    ]);

    const quote = await new FourMemeQuoteSource().quote(
      fourContext({
        inputToken: bnb,
        outputToken: fourToken,
        payAmount: '',
        receiveAmount: '300',
        quoteSide: 'exactOut',
      }),
      { requestKey: 'four-exact-out' },
    );

    expect(quote.sourceId).toBe('fourmeme');
    expect(quote.inputAmount).toBe(requiredInput.toString());
    expect(quote.outputAmount).toBe(requestedAmountOut.toString());
    expect(quote.maxPayAmount).toBe(((requiredInput * 10050n) / 10000n).toString());
    expect(quote.preview?.quoteSide).toBe('EXACT_OUTPUT');
    expect(multicallMock).toHaveBeenCalledWith(
      expect.objectContaining({
        contracts: expect.arrayContaining([
          expect.objectContaining({
            functionName: 'tryBuy',
            args: [fourToken.address, requestedAmountOut, 0n],
          }),
        ]),
      }),
    );
  });

  it('exposes FourMeme token8 directional buy and sell taxes', async () => {
    const template = 8n << 10n;
    const tokenInfo = [
      ZERO_ADDRESS,
      usdt.address,
      template,
      0n,
      1000n,
      0n,
      0n,
      500n,
      0n,
      0n,
      0n,
      0n,
      0n,
    ] as const;
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === '_tokenInfos') return tokenInfo;
      if (functionName === 'feeRateBuy') return 1n;
      if (functionName === 'feeRateSell') return 5n;
      throw new Error(`unexpected ${functionName}`);
    });
    multicallMock.mockResolvedValueOnce([
      tokenInfo,
      [ZERO_ADDRESS, usdt.address, 10n * 10n ** 18n, 0n],
    ]);

    const quote = await new FourMemeQuoteSource().quote(
      fourContext(),
      { requestKey: 'four-token8-tax' },
    );

    expect(quote.internalDetails).toMatchObject({
      taxRateText: '5',
      buyTaxBps: 100,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
  });

  it('does not quote BNB against a non-native raised token', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === '_tokenInfos') {
        return [ZERO_ADDRESS, raisedTokenAddress, 1n, 0n, 1000n, 0n, 0n, 500n, 0n, 0n, 0n, 0n, 0n];
      }
      throw new Error(`unexpected ${functionName}`);
    });

    await expect(new FourMemeQuoteSource().quote(
      fourContext({ inputToken: bnb, outputToken: fourToken, payAmount: '1' }),
      { requestKey: 'four-non-native-raised-token' },
    )).rejects.toBeInstanceOf(QuoteUnsupportedError);
    expect(multicallMock).not.toHaveBeenCalled();
  });
});
