import '../fixtures/legacy-evm-engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { clearHandlerPoolTypeCache } from '../../src/ecosystems/evm/domains/handler/handler-pool-types';
import { OpenFourQuoteSource } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-quote-source';
import type { QuoteRequestContext } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const readContractMock = vi.hoisted(() => vi.fn());
const multicallMock = vi.hoisted(() => vi.fn());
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
    multicall: multicallMock,
    call: callMock,
  }),
}));

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 0 };
const wbnb = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' as const;
const openToken: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'OPEN',
  name: 'Open Token',
  decimals: 0,
};

function context(overrides: Partial<QuoteRequestContext> = {}): QuoteRequestContext {
  return {
    chainId: 56,
    inputToken: bnb,
    outputToken: openToken,
    payAmount: '100',
    receiveAmount: '',
    quoteSide: 'exactIn',
    slippageBps: 50,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: '8',
    account: '0x2222222222222222222222222222222222222222',
    ...overrides,
  };
}

function openFourInfo(paused = false) {
  return [
    1,
    '0x0000000000000000000000000000000000000001',
    1n,
    openToken.address,
    'Open Token',
    'OPEN',
    0n,
    0n,
    1000n,
    wbnb,
    '0x0000000000000000000000000000000000000002',
    '0x0000000000000000000000000000000000000003',
    '0x0000000000000000000000000000000000000004',
    '0x0000000000000000000000000000000000000005',
    '0x0000000000000000000000000000000000000006',
    '0x0000000000000000000000000000000000000007',
    1n,
    true,
    paused,
    false,
  ];
}

function snapshot(available = true, lastPrice = 10n ** 18n) {
  return [available, 1000n, 1000n, 600n, 750n, 750n, 400n, lastPrice];
}

function estimate({ curveQuote = 100n, totalFee = 5n, userPays = 100n, userReceives = 95n, tokenAmount = 200n } = {}) {
  return [curveQuote, totalFee, userPays, userReceives, tokenAmount, 1n];
}

function mockOpenFour({ paused = false, available = true, estimateValue = estimate() } = {}) {
  readContractMock.mockImplementation(({ functionName, args, address }: { functionName: string; args?: string[]; address?: string }) => {
    if (functionName === 'tokens') {
      return Promise.resolve(args?.[0]?.toLowerCase() === openToken.address.toLowerCase()
        ? openFourInfo(paused)
        : { exists: false });
    }
    if (functionName === 'tokenPhase') {
      return address?.toLowerCase() === openToken.address.toLowerCase()
        ? Promise.resolve(2)
        : Promise.reject(new Error('not OpenFour token'));
    }
    if (functionName.startsWith('estimate')) return Promise.resolve(estimateValue);
    return Promise.reject(new Error(`unexpected ${functionName}`));
  });
  multicallMock.mockResolvedValue([openFourInfo(paused), snapshot(available)]);
}

describe('OpenFourQuoteSource', () => {
  beforeEach(() => {
    clearHandlerPoolTypeCache();
    readContractMock.mockReset();
    multicallMock.mockReset();
    callMock.mockReset();
    callMock.mockResolvedValue({ data: '0x' });
    handlerReadContractMock.mockReset();
    handlerReadContractMock.mockResolvedValue([2n]);
  });

  it('quotes OpenFour buy exactIn through estimateBuyByBudget', async () => {
    mockOpenFour();

    const quote = await new OpenFourQuoteSource().quote(context(), { requestKey: 'k1' });

    expect(quote.sourceId).toBe('openfour');
    expect(quote.outputAmount).toBe('200');
    expect(quote.minReceiveAmount).toBe('199');
    expect(quote.internalDetails).toMatchObject({
      kind: 'openfour',
      status: 0,
      taxRateText: '5',
      progressRate: 25,
      availableAmount: '750',
      raisedAmount: '400',
      saleRaisedAmount: '1000',
    });
    expect(readContractMock).toHaveBeenCalledWith(expect.objectContaining({ functionName: 'estimateBuyByBudget' }));
    expect(quote.preview?.route?.protocols).toEqual(['OpenFour']);
  });

  it('quotes OpenFour buy exactOut through estimateBuy', async () => {
    mockOpenFour({ estimateValue: estimate({ userPays: 1000n, tokenAmount: 200n }) });

    const quote = await new OpenFourQuoteSource().quote(
      context({ quoteSide: 'exactOut', payAmount: '', receiveAmount: '200' }),
      { requestKey: 'k2' },
    );

    expect(quote.inputAmount).toBe('1000');
    expect(quote.maxPayAmount).toBe('1005');
    expect(quote.preview?.quoteSide).toBe('EXACT_OUTPUT');
    expect(readContractMock).toHaveBeenCalledWith(expect.objectContaining({ functionName: 'estimateBuy' }));
  });

  it('rejects a buy when the real Vault cannot transfer the OpenFour token', async () => {
    mockOpenFour();
    callMock.mockRejectedValueOnce(new Error('SafeERC20: low-level call failed'));

    await expect(new OpenFourQuoteSource().quote(context(), { requestKey: 'blocked-transfer' }))
      .rejects.toThrow('此OPEN暂不可交易。');
  });

  it('quotes OpenFour sell exactIn through estimateSell', async () => {
    mockOpenFour({ estimateValue: estimate({ userReceives: 95n, tokenAmount: 100n }) });

    const quote = await new OpenFourQuoteSource().quote(
      context({ inputToken: openToken, outputToken: bnb, payAmount: '100' }),
      { requestKey: 'k3' },
    );

    expect(quote.outputAmount).toBe('95');
    expect(quote.minReceiveAmount).toBe('94');
    expect(readContractMock).toHaveBeenCalledWith(expect.objectContaining({ functionName: 'estimateSell' }));
  });

  it('quotes OpenFour sell exactOut from snapshot lastPrice and returns unavailable status for paused pools', async () => {
    mockOpenFour();
    const quote = await new OpenFourQuoteSource().quote(
      context({ inputToken: openToken, outputToken: bnb, payAmount: '', receiveAmount: '100', quoteSide: 'exactOut' }),
      { requestKey: 'k4' },
    );

    expect(quote.inputAmount).toBe('100');
    expect(quote.maxPayAmount).toBe('100');
    expect(quote.outputAmount).toBe('100');
    expect(readContractMock).not.toHaveBeenCalledWith(expect.objectContaining({ functionName: 'estimateSell' }));

    mockOpenFour({ paused: true });
    await expect(new OpenFourQuoteSource().quote(context(), { requestKey: 'k5' })).resolves.toMatchObject({
      internalDetails: { status: 1 },
    });
  });
});
