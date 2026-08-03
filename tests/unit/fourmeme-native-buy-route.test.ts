import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BSC_WBNB_ADDRESS, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chain-addresses';
import {
  applyFourMemeStockRouterInputFee,
  quoteFourMemePancakeV3StockNativeBuy,
  resolveFourMemePancakeV3StockQuote,
} from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-native-buy-route';
import { QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import type { RouteFiOnchainQuoteResult } from '../../src/ecosystems/evm/domains/routefi/onchain/types';

const routeFiCallMock = vi.hoisted(() => vi.fn());
const internalMulticallMock = vi.hoisted(() => vi.fn());
const internalReadContractMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts', () => ({
  getFourMemeContracts: () => ({
    owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
    contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
    helper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
    stockRouter: '0x1de460f363AF910f51726DEf188F9004276Bf4bc',
    stockV3Factory: '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865',
  }),
}));

vi.mock('../../src/ecosystems/evm/domains/routefi/onchain/config', () => ({
  getRouteFiOnchainConfig: () => ({
    enabled: true,
    contracts: {
      quoteEngine: '0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95',
      swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
    },
  }),
}));

vi.mock('../../src/ecosystems/evm/domains/routefi/onchain/quote-rpc-client', () => ({
  createRouteFiQuoteRpcClient: () => ({ call: routeFiCallMock }),
}));

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/internal-public-client', () => ({
  createInternalPublicClient: () => ({
    multicall: internalMulticallMock,
    readContract: internalReadContractMock,
  }),
}));

const raisedTokenAddress = '0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436' as const;
const router = '0x1de460f363AF910f51726DEf188F9004276Bf4bc' as const;
const factory = '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865' as const;
const pool = '0xdEbed59510885E29CE1D3DA0e5412d49D21f0354' as const;

function buildQuote(overrides: Partial<RouteFiOnchainQuoteResult> = {}): RouteFiOnchainQuoteResult {
  return {
    ok: true,
    route: {
      legs: [
        {
          protocolType: 1,
          venueKey: `0x${'11'.repeat(32)}`,
          adapter: '0x1111111111111111111111111111111111111111',
          tokenIn: BSC_WBNB_ADDRESS,
          tokenOut: raisedTokenAddress,
          pool,
          fee: 2500,
          adapterData: '0x',
          poolHops: 1,
        },
      ],
      poolHopCount: 1,
      routeHash: `0x${'22'.repeat(32)}`,
    },
    amountIn: 990n,
    amountOut: 500n,
    amountOutMin: 495n,
    requiredAmountIn: 0n,
    maxAmountIn: 0n,
    feeAmount: 0n,
    feeToken: ZERO_ADDRESS,
    candidateCount: 1n,
    failedCandidateCount: 0n,
    reason: `0x${'00'.repeat(32)}`,
    ...overrides,
  };
}

const poolIdentity = {
  pool,
  canonicalPool: pool,
  factory,
  token0: raisedTokenAddress,
  token1: BSC_WBNB_ADDRESS as `0x${string}`,
  fee: 2500,
};

describe('FourMeme stock native buy route', () => {
  beforeEach(() => {
    routeFiCallMock.mockReset();
    internalMulticallMock.mockReset();
    internalReadContractMock.mockReset();
  });

  it('quotes the DEX leg after the stock router 1% input fee', () => {
    expect(applyFourMemeStockRouterInputFee(1_000n)).toBe(990n);
    expect(applyFourMemeStockRouterInputFee(99n)).toBe(98n);
  });

  it('accepts only the verified single-pool Pancake V3 route', () => {
    expect(resolveFourMemePancakeV3StockQuote({
      quote: buildQuote(),
      raisedTokenAddress,
      router,
      expectedFactory: factory,
      poolIdentity,
      expectedAmountIn: 990n,
    })).toEqual({
      quoteAmount: 500n,
      route: {
        kind: 'pancake-v3-stock',
        router,
        factory,
        pool,
        fee: 2500,
        tokenMiddle: raisedTokenAddress,
      },
    });
  });

  it('uses a direct non-batched RouteFi read and verifies the canonical factory pool', async () => {
    const quote = buildQuote();
    routeFiCallMock.mockResolvedValue({
      data: encodeFunctionResult({
        abi: QUOTE_ENGINE_ABI,
        functionName: 'quoteBestExactInput',
        result: quote,
      }),
    });
    internalMulticallMock.mockResolvedValue([
      factory,
      raisedTokenAddress,
      BSC_WBNB_ADDRESS,
      2500,
    ]);
    internalReadContractMock.mockResolvedValue(pool);

    await expect(quoteFourMemePancakeV3StockNativeBuy({
      chainId: 56,
      raisedTokenAddress,
      inputAmount: 1_000n,
      slippageBps: 50,
    })).resolves.toMatchObject({
      quoteAmount: 500n,
      route: { kind: 'pancake-v3-stock', pool, fee: 2500 },
    });

    expect(routeFiCallMock).toHaveBeenCalledWith(expect.objectContaining({ batch: false }));
    const routeFiCall = routeFiCallMock.mock.calls[0][0];
    const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: routeFiCall.data });
    expect(decoded.functionName).toBe('quoteBestExactInput');
    expect(decoded.args[0]).toMatchObject({
      tokenIn: ZERO_ADDRESS,
      tokenOut: raisedTokenAddress,
      amountIn: 990n,
      amountOut: 0n,
      feeMode: 0,
    });
    expect(internalReadContractMock).toHaveBeenCalledWith(expect.objectContaining({
      address: factory,
      functionName: 'getPool',
      args: [BSC_WBNB_ADDRESS, raisedTokenAddress, 2500],
    }));
  });

  it('rejects multi-hop, charged, or mismatched pool identities', () => {
    const baseInput = {
      raisedTokenAddress,
      router,
      expectedFactory: factory,
      poolIdentity,
      expectedAmountIn: 990n,
    };

    expect(() => resolveFourMemePancakeV3StockQuote({
      ...baseInput,
      quote: buildQuote({ feeAmount: 1n }),
    })).toThrow('FOURMEME_STOCK_ROUTE_UNAVAILABLE');
    expect(() => resolveFourMemePancakeV3StockQuote({
      ...baseInput,
      quote: buildQuote({ route: { ...buildQuote().route, poolHopCount: 2 } }),
    })).toThrow('FOURMEME_STOCK_ROUTE_UNAVAILABLE');
    expect(() => resolveFourMemePancakeV3StockQuote({
      ...baseInput,
      poolIdentity: { ...poolIdentity, factory: '0x2222222222222222222222222222222222222222' },
      quote: buildQuote(),
    })).toThrow('FOURMEME_STOCK_ROUTE_UNAVAILABLE');
  });
});
