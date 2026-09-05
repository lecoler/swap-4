import '../fixtures/legacy-evm-engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { clearHandlerPoolTypeCache } from '../../src/ecosystems/evm/domains/handler/handler-pool-types';
import { getFlapContracts } from '../../src/ecosystems/evm/domains/quotes/internal/flap-contracts';
import { FlapQuoteSource } from '../../src/ecosystems/evm/domains/quotes/internal/flap-quote-source';
import { buildInternalCapabilityRevision } from '../../src/ecosystems/evm/domains/quotes/internal/internal-execution';
import { buildInternalPoolSessionKey } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';
import { QuoteUnsupportedError, type QuoteRequestContext, type QuoteSource } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const readContractMock = vi.hoisted(() => vi.fn());
const handlerReadContractMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/handler/handler-client', () => ({
  createHandlerPublicClient: () => ({
    readContract: handlerReadContractMock,
  }),
}));

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/internal-public-client', () => ({
  createInternalPublicClient: () => ({
    readContract: readContractMock,
  }),
}));

const wbnbAddress = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' as const;
const flapToken = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'FLAP',
  name: 'Flap Token',
  decimals: 18,
} as Token;

function flapContext(overrides: Partial<QuoteRequestContext> = {}): QuoteRequestContext {
  return {
    chainId: 56,
    inputToken: {
      chainId: 56,
      address: ZERO_ADDRESS,
      symbol: 'BNB',
      name: 'BNB',
      decimals: 18,
    },
    outputToken: flapToken,
    payAmount: '1',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 50,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: '8',
    ...overrides,
  };
}

function flapTokenInfo() {
  return {
    status: 1,
    reserve: 10_000n,
    circulatingSupply: 100_000n,
    price: 1n,
    tokenVersion: 1,
    r: 0n,
    h: 0n,
    k: 0n,
    dexSupplyThresh: 0n,
    quoteTokenAddress: wbnbAddress,
    nativeToQuoteSwapEnabled: true,
    extensionID: `0x${'0'.repeat(64)}` as `0x${string}`,
    buyTaxRate: 100n,
    sellTaxRate: 200n,
    pool: `0x${'2'.repeat(40)}` as `0x${string}`,
    progress: 10n ** 18n,
    lpFeeProfile: 0,
    dexId: 0,
  };
}

describe('FlapQuoteSource', () => {
  beforeEach(() => {
    clearHandlerPoolTypeCache();
    readContractMock.mockReset();
    handlerReadContractMock.mockReset();
    handlerReadContractMock.mockResolvedValue([3n]);
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === 'getTokenV8Safe') return flapTokenInfo();
      throw new Error(`unexpected ${functionName}`);
    });
  });

  it('keeps Flap ahead of RouteFi when the pair is internal', async () => {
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
      () => new FlapQuoteSource(),
    ]);

    await expect(registry.select(flapContext())).resolves.toMatchObject({ id: 'flap' });
  });

  it('does not fall back to RouteFi for unsupported Flap exact-output quotes', async () => {
    await expect(
      new FlapQuoteSource().quote(flapContext({ quoteSide: 'exactOut' }), { requestKey: 'k1' }),
    ).rejects.toBeInstanceOf(QuoteUnsupportedError);
  });

  it('keeps Flap progress as a ratio from getTokenV8Safe X18 progress', async () => {
    const chainProgress = 615_530_340_866_159_634n;
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === 'getTokenV8Safe') return { ...flapTokenInfo(), progress: chainProgress };
      if (functionName === 'quoteExactInput') return 1n * 10n ** 18n;
      throw new Error(`unexpected ${functionName}`);
    });

    const quote = await new FlapQuoteSource().quote(flapContext(), { requestKey: 'flap-progress' });

    expect(quote.internalDetails?.progressRate).toBeCloseTo(0.61553, 5);
  });

  it('exposes current asymmetric Flap buy and sell taxes', async () => {
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === 'getTokenV8Safe') {
        return { ...flapTokenInfo(), buyTaxRate: 300n, sellTaxRate: 500n };
      }
      if (functionName === 'quoteExactInput') return 1n * 10n ** 18n;
      throw new Error(`unexpected ${functionName}`);
    });

    const quote = await new FlapQuoteSource().quote(flapContext(), { requestKey: 'flap-directional-tax' });

    expect(quote.internalDetails).toMatchObject({
      taxRateText: '3',
      buyTaxBps: 300,
      sellTaxBps: 500,
      transferTaxBps: 0,
    });
  });

  it('quotes native sell output with the official zero-address Portal sentinel', async () => {
    readContractMock.mockImplementation(async ({ functionName, args }) => {
      if (functionName === 'getTokenV8Safe') return flapTokenInfo();
      if (functionName === 'quoteExactInput') {
        expect(args[0]).toMatchObject({
          inputToken: flapToken.address,
          outputToken: ZERO_ADDRESS,
          inputAmount: 10_000n * 10n ** 18n,
        });
        return 95n * 10n ** 18n;
      }
      throw new Error(`unexpected ${functionName}`);
    });

    const quote = await new FlapQuoteSource().quote(
      flapContext({
        inputToken: flapToken,
        outputToken: {
          chainId: 56,
          address: ZERO_ADDRESS,
          symbol: 'BNB',
          name: 'BNB',
          decimals: 18,
        },
        payAmount: '10000',
      }),
      { requestKey: 'flap-sell' },
    );

    expect(quote.outputAmount).toBe((95n * 10n ** 18n).toString());
    expect(readContractMock).toHaveBeenCalledTimes(3);
  });

  it('does not quote BNB against a non-native raised token', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    readContractMock.mockImplementation(async ({ functionName }) => {
      if (functionName === 'getTokenV8Safe') {
        return {
          ...flapTokenInfo(),
          quoteTokenAddress: raisedTokenAddress,
          nativeToQuoteSwapEnabled: true,
        };
      }
      throw new Error(`unexpected ${functionName}`);
    });

    await expect(new FlapQuoteSource().quote(
      flapContext(),
      { requestKey: 'flap-non-native-raised-token' },
    )).rejects.toBeInstanceOf(QuoteUnsupportedError);
    expect(readContractMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'quoteExactInput' }),
    );
  });

  it('quotes BNB against an ERC20 raised-token pool only with an explicit native intent', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const tokenInfo = {
      ...flapTokenInfo(),
      quoteTokenAddress: raisedTokenAddress,
      nativeToQuoteSwapEnabled: true,
    };
    const contract = getFlapContracts(56)!.contract;
    const capabilityRevision = buildInternalCapabilityRevision({
      kind: 'flap',
      contract,
      mainTokenAddress: flapToken.address,
      actualRaisedTokenAddress: raisedTokenAddress,
      status: tokenInfo.status,
      templateOrVersion: tokenInfo.tokenVersion,
      nativeToQuoteSwapEnabled: tokenInfo.nativeToQuoteSwapEnabled,
      buyTaxRate: tokenInfo.buyTaxRate,
      sellTaxRate: tokenInfo.sellTaxRate,
    });
    readContractMock.mockImplementation(async ({ functionName, args }) => {
      if (functionName === 'getTokenV8Safe') return tokenInfo;
      if (functionName === 'quoteExactInput') {
        expect(args[0]).toMatchObject({
          inputToken: ZERO_ADDRESS,
          outputToken: flapToken.address,
          inputAmount: 1n * 10n ** 18n,
        });
        return 25n * 10n ** 18n;
      }
      throw new Error(`unexpected ${functionName}`);
    });

    const quote = await new FlapQuoteSource().quote(flapContext({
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
        capabilityRevision,
      },
    }), { requestKey: 'flap-native-bridge-buy' });

    expect(quote.outputAmount).toBe((25n * 10n ** 18n).toString());
    expect(quote.raw).toMatchObject({
      executionRoute: 'flap-native-bridge',
      contractInputTokenAddress: ZERO_ADDRESS,
      contractOutputTokenAddress: flapToken.address,
    });
  });

  it('quotes an ERC20 raised-token pool sell to BNB without reusing the buy capability flag', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const tokenInfo = {
      ...flapTokenInfo(),
      quoteTokenAddress: raisedTokenAddress,
      nativeToQuoteSwapEnabled: false,
    };
    const contract = getFlapContracts(56)!.contract;
    const capabilityRevision = buildInternalCapabilityRevision({
      kind: 'flap',
      contract,
      mainTokenAddress: flapToken.address,
      actualRaisedTokenAddress: raisedTokenAddress,
      status: tokenInfo.status,
      templateOrVersion: tokenInfo.tokenVersion,
      nativeToQuoteSwapEnabled: tokenInfo.nativeToQuoteSwapEnabled,
      buyTaxRate: tokenInfo.buyTaxRate,
      sellTaxRate: tokenInfo.sellTaxRate,
    });
    readContractMock.mockImplementation(async ({ functionName, args }) => {
      if (functionName === 'getTokenV8Safe') return tokenInfo;
      if (functionName === 'quoteExactInput') {
        expect(args[0]).toMatchObject({
          inputToken: flapToken.address,
          outputToken: ZERO_ADDRESS,
          inputAmount: 10_000n * 10n ** 18n,
        });
        return 95n * 10n ** 18n;
      }
      throw new Error(`unexpected ${functionName}`);
    });

    const quote = await new FlapQuoteSource().quote(flapContext({
      inputToken: flapToken,
      outputToken: {
        chainId: 56,
        address: ZERO_ADDRESS,
        symbol: 'BNB',
        name: 'BNB',
        decimals: 18,
      },
      payAmount: '10000',
      internalIntent: {
        kind: 'flap',
        mainTokenAddress: flapToken.address,
        actualRaisedTokenAddress: raisedTokenAddress,
        settlementPreference: 'native',
        direction: 'sell',
        executionRoute: 'flap-native-bridge',
        sessionKey: buildInternalPoolSessionKey({
          chainId: 56,
          kind: 'flap',
          mainTokenAddress: flapToken.address,
        }),
        capabilityRevision,
      },
    }), { requestKey: 'flap-native-bridge-sell' });

    expect(quote.outputAmount).toBe((95n * 10n ** 18n).toString());
    expect(quote.raw).toMatchObject({
      executionRoute: 'flap-native-bridge',
      contractInputTokenAddress: flapToken.address,
      contractOutputTokenAddress: ZERO_ADDRESS,
      approvalSpender: contract,
      swapTarget: contract,
    });
  });
});
