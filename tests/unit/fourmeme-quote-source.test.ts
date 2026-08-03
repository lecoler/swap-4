import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { clearHandlerPoolTypeCache } from '../../src/ecosystems/evm/domains/handler/handler-pool-types';
import { FourMemeQuoteSource } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-quote-source';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';
import type { QuoteRequestContext, QuoteSource } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const readContractMock = vi.hoisted(() => vi.fn());
const multicallMock = vi.hoisted(() => vi.fn());
const handlerReadContractMock = vi.hoisted(() => vi.fn());
const stockNativeBuyQuoteMock = vi.hoisted(() => vi.fn());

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

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/fourmeme-native-buy-route', () => ({
  quoteFourMemePancakeV3StockNativeBuy: stockNativeBuyQuoteMock,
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
    feeConfigVersion: '7',
    ...overrides,
  };
}

describe('FourMemeQuoteSource', () => {
  beforeEach(() => {
    clearHandlerPoolTypeCache();
    readContractMock.mockReset();
    multicallMock.mockReset();
    handlerReadContractMock.mockReset();
    stockNativeBuyQuoteMock.mockReset();
    stockNativeBuyQuoteMock.mockRejectedValue(new Error('no stock route'));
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

  it('quotes a non-native raised-token buy through the Helper3 BNB bridge', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const tokenInfo = [
      ZERO_ADDRESS,
      raisedTokenAddress,
      1n,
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
    const quoteAmount = 2n * 10n ** 18n;
    const outputAmount = 300n * 10n ** 18n;
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === '_tokenInfos') return tokenInfo;
      if (functionName === 'tryBuy') {
        return [
          ZERO_ADDRESS,
          raisedTokenAddress,
          outputAmount,
          quoteAmount,
          0n,
          0n,
          quoteAmount,
          quoteAmount,
        ];
      }
      throw new Error(`unexpected ${functionName}`);
    });
    multicallMock.mockResolvedValueOnce([tokenInfo, quoteAmount]);

    const quote = await new FourMemeQuoteSource().quote(
      fourContext({
        inputToken: bnb,
        outputToken: fourToken,
        payAmount: '1',
      }),
      { requestKey: 'four-native-bridge' },
    );

    expect(quote.outputAmount).toBe(outputAmount.toString());
    expect(quote.raw).toMatchObject({
      kind: 'fourmeme',
      execution: 'native-buy',
      nativeBuyRoute: { kind: 'helper3' },
    });
    expect(multicallMock).toHaveBeenCalledWith(expect.objectContaining({
      contracts: expect.arrayContaining([
        expect.objectContaining({
          functionName: 'calcTokenOut',
          args: [raisedTokenAddress, 1n * 10n ** 18n],
        }),
      ]),
    }));
    expect(readContractMock).toHaveBeenCalledWith(expect.objectContaining({
      functionName: 'tryBuy',
      args: [fourToken.address, 0n, quoteAmount],
    }));
  });

  it('falls back to a verified Pancake V3 stock route when Helper3 has no path', async () => {
    const raisedTokenAddress = '0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436' as const;
    const pool = '0xdEbed59510885E29CE1D3DA0e5412d49D21f0354' as const;
    const tokenInfo = [
      ZERO_ADDRESS,
      raisedTokenAddress,
      1n,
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
    const quoteAmount = 2n * 10n ** 18n;
    const outputAmount = 300n * 10n ** 18n;
    multicallMock.mockRejectedValueOnce(new Error('Empty Path'));
    stockNativeBuyQuoteMock.mockResolvedValueOnce({
      quoteAmount,
      route: {
        kind: 'pancake-v3-stock',
        router: '0x1de460f363AF910f51726DEf188F9004276Bf4bc',
        factory: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865',
        pool,
        fee: 2500,
        tokenMiddle: raisedTokenAddress,
      },
    });
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === '_tokenInfos') return tokenInfo;
      if (functionName === 'tryBuy') {
        return [ZERO_ADDRESS, raisedTokenAddress, outputAmount, quoteAmount, 0n, 0n, quoteAmount, quoteAmount];
      }
      throw new Error(`unexpected ${functionName}`);
    });

    const quote = await new FourMemeQuoteSource().quote(
      fourContext({ inputToken: bnb, outputToken: fourToken, payAmount: '1' }),
      { requestKey: 'four-stock-native-bridge' },
    );

    expect(quote.routeLabel).toBe('Pancake V3 → FourMeme');
    expect(quote.routeTokens.map((address) => address.toLowerCase())).toEqual([
      bnb.address,
      raisedTokenAddress.toLowerCase(),
      fourToken.address,
    ]);
    expect(quote.raw).toMatchObject({
      kind: 'fourmeme',
      execution: 'native-buy',
      nativeBuyRoute: {
        kind: 'pancake-v3-stock',
        pool,
        fee: 2500,
      },
    });
    expect(stockNativeBuyQuoteMock).toHaveBeenCalledWith({
      chainId: 56,
      raisedTokenAddress: raisedTokenAddress.toLowerCase(),
      inputAmount: 1n * 10n ** 18n,
      slippageBps: 50,
    });
  });
});
