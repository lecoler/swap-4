import '../fixtures/legacy-evm-engine';
import { encodeFunctionResult } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { clearHandlerPoolTypeCache } from '../../src/ecosystems/evm/domains/handler/handler-pool-types';
import { getFourMemeContracts } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts';
import { fourMemeQuoteAbi } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-quote-abi';
import { FourMemeQuoteSource } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-quote-source';
import { buildInternalCapabilityRevision } from '../../src/ecosystems/evm/domains/quotes/internal/internal-execution';
import { buildInternalPoolSessionKey } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';
import {
  QuoteUnsupportedError,
  type QuoteRequestContext,
  type QuoteSource,
} from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const readContractMock = vi.hoisted(() => vi.fn());
const callMock = vi.hoisted(() => vi.fn());
const handlerReadContractMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/handler/handler-client', () => ({
  createHandlerPublicClient: () => ({
    readContract: handlerReadContractMock,
  }),
}));

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/internal-public-client', () => ({
  createInternalPublicClient: () => ({
    readContract: readContractMock,
    call: callMock,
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
    callMock.mockReset();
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
      if (functionName === 'tryBuy') {
        return [ZERO_ADDRESS, ZERO_ADDRESS, requestedAmountOut, requiredInput, 0n, requiredInput, 0n, requiredInput];
      }
      throw new Error(`unexpected ${functionName}`);
    });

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
    expect(readContractMock).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'tryBuy',
        args: [fourToken.address, requestedAmountOut, 0n],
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
      if (functionName === 'trySell') {
        return [getFourMemeContracts(56)!.contract, usdt.address, 10n * 10n ** 18n, 0n];
      }
      throw new Error(`unexpected ${functionName}`);
    });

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

  it('keeps regular FourMeme tokens as a confirmed zero-tax quote', async () => {
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === '_tokenInfos') {
        return [ZERO_ADDRESS, usdt.address, 1n, 0n, 1000n, 0n, 0n, 500n, 0n, 0n, 0n, 0n, 0n];
      }
      if (functionName === 'trySell') {
        return [getFourMemeContracts(56)!.contract, usdt.address, 10n * 10n ** 18n, 0n];
      }
      throw new Error(`unexpected ${functionName}`);
    });

    const quote = await new FourMemeQuoteSource().quote(
      fourContext(),
      { requestKey: 'four-regular-zero-tax' },
    );

    expect(quote.internalDetails).toMatchObject({
      taxRateText: undefined,
      autoSlippageTaxRateText: '0',
      buyTaxBps: 0,
      sellTaxBps: 0,
      transferTaxBps: 0,
    });
    expect(readContractMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'feeRateBuy' }),
    );
    expect(readContractMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'feeRateSell' }),
    );
  });

  it('rejects a helper quote whose raised-token identity changed', async () => {
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === '_tokenInfos') {
        return [ZERO_ADDRESS, usdt.address, 1n, 0n, 1000n, 0n, 0n, 500n, 0n, 0n, 0n, 0n, 0n];
      }
      if (functionName === 'trySell') {
        return [
          getFourMemeContracts(56)!.contract,
          '0x2222222222222222222222222222222222222222',
          10n * 10n ** 18n,
          0n,
        ];
      }
      throw new Error(`unexpected ${functionName}`);
    });

    await expect(new FourMemeQuoteSource().quote(
      fourContext(),
      { requestKey: 'four-raised-token-changed' },
    )).rejects.toThrow('FOURMEME_RAISED_TOKEN_CHANGED');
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
    expect(readContractMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'tryBuy' }),
    );
  });

  it('quotes a one-transaction BNB buy for an ERC20 raised-token pool', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const tokenManager = '0x3333333333333333333333333333333333333333' as const;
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
    const contracts = getFourMemeContracts(56)!;
    const capabilityRevision = buildInternalCapabilityRevision({
      kind: 'fourmeme',
      contract: contracts.contract,
      helper: contracts.helper,
      mainTokenAddress: fourToken.address,
      actualRaisedTokenAddress: raisedTokenAddress,
      status: tokenInfo[12],
      templateOrVersion: tokenInfo[2],
    });
    readContractMock.mockImplementation(async ({ functionName, args }) => {
      if (functionName === '_tokenInfos') return tokenInfo;
      if (functionName === 'tryBuy') {
        expect(args).toEqual([fourToken.address, 0n, 50n * 10n ** 18n]);
        return [tokenManager, raisedTokenAddress, 500n * 10n ** 18n, 0n, 0n, 0n, 0n, 0n];
      }
      throw new Error(`unexpected ${functionName}`);
    });
    callMock.mockResolvedValue({
      data: encodeFunctionResult({
        abi: fourMemeQuoteAbi,
        functionName: 'calcTokenOut',
        result: 50n * 10n ** 18n,
      }),
    });

    const quote = await new FourMemeQuoteSource().quote(fourContext({
      inputToken: bnb,
      outputToken: fourToken,
      account: '0x4444444444444444444444444444444444444444',
      internalIntent: {
        kind: 'fourmeme',
        mainTokenAddress: fourToken.address,
        actualRaisedTokenAddress: raisedTokenAddress,
        settlementPreference: 'native',
        direction: 'buy',
        executionRoute: 'fourmeme-native-bridge',
        sessionKey: buildInternalPoolSessionKey({
          chainId: 56,
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
        }),
        capabilityRevision,
      },
    }), { requestKey: 'four-native-bridge-buy' });

    expect(quote.outputAmount).toBe((500n * 10n ** 18n).toString());
    expect(quote.raw).toMatchObject({
      executionRoute: 'fourmeme-native-bridge',
      swapTarget: contracts.helper,
      recipient: '0x4444444444444444444444444444444444444444',
    });
    expect(callMock).toHaveBeenCalledWith(expect.objectContaining({ to: contracts.helper }));
  });

  it('quotes a one-transaction BNB sell and binds approval to the returned TokenManager', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const tokenManager = '0x3333333333333333333333333333333333333333' as const;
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
    const contracts = getFourMemeContracts(56)!;
    const capabilityRevision = buildInternalCapabilityRevision({
      kind: 'fourmeme',
      contract: contracts.contract,
      helper: contracts.helper,
      mainTokenAddress: fourToken.address,
      actualRaisedTokenAddress: raisedTokenAddress,
      status: tokenInfo[12],
      templateOrVersion: tokenInfo[2],
    });
    readContractMock.mockImplementation(async ({ functionName, args }) => {
      if (functionName === '_tokenInfos') return tokenInfo;
      if (functionName === 'trySell') {
        expect(args).toEqual([fourToken.address, 1n * 10n ** 18n]);
        return [tokenManager, raisedTokenAddress, 10n * 10n ** 18n, 0n];
      }
      throw new Error(`unexpected ${functionName}`);
    });
    callMock.mockResolvedValue({
      data: encodeFunctionResult({
        abi: fourMemeQuoteAbi,
        functionName: 'calcEthOut',
        result: 5n * 10n ** 17n,
      }),
    });

    const quote = await new FourMemeQuoteSource().quote(fourContext({
      inputToken: fourToken,
      outputToken: bnb,
      account: '0x4444444444444444444444444444444444444444',
      internalIntent: {
        kind: 'fourmeme',
        mainTokenAddress: fourToken.address,
        actualRaisedTokenAddress: raisedTokenAddress,
        settlementPreference: 'native',
        direction: 'sell',
        executionRoute: 'fourmeme-native-bridge',
        sessionKey: buildInternalPoolSessionKey({
          chainId: 56,
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
        }),
        capabilityRevision,
      },
    }), { requestKey: 'four-native-bridge-sell' });

    expect(quote.outputAmount).toBe((5n * 10n ** 17n).toString());
    expect(quote.raw).toMatchObject({
      executionRoute: 'fourmeme-native-bridge',
      approvalSpender: tokenManager,
      swapTarget: contracts.helper,
    });
  });
});
