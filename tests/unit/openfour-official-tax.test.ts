import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBscInternalAggregatorDetails } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-details';
import { buildBscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-intent';
import { buildOpenFourCapabilityRevision } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-mapper';
import { resolveInternalTradeTax } from '../../src/ecosystems/evm/domains/quotes/internal/internal-trade-tax';
import { BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/internal-market-aggregator';

const mocks = vi.hoisted(() => ({ multicall: vi.fn(), readContract: vi.fn(), transferable: vi.fn() }));
vi.mock('../../src/ecosystems/evm/domains/quotes/internal/internal-public-client', () => ({
  createInternalPublicClient: () => mocks,
}));
vi.mock('../../src/ecosystems/evm/domains/quotes/internal/openfour-transfer-liveness', () => ({
  assertOpenFourBuyTransferable: mocks.transferable,
}));

const main = '0xfafA125BEcA1843CFc5313FCedBB83c9542C19D0' as const;
const raised = '0x0000000000000000000000000000000000000000' as const;
const runtime = { presetId: 1n, token: main, quoteAsset: raised, vault: main, exists: true, paused: false };
const success = (result: unknown) => ({ status: 'success', result });
const snapshot = { available: true, initialTokenLiquidity: 1000n, currentTokenLiquidity: 900n };
function input(sell = false) {
  const match = { kind: 'openfour' as const, mainTokenAddress: main, raisedTokenAddress: raised, isSell: sell };
  const mainToken = { chainId: 56, address: main, decimals: 18, name: 'OPEN', symbol: 'OPEN' };
  const raisedToken = { ...mainToken, address: raised, symbol: 'BNB' };
  const context = { chainId: 56, inputToken: sell ? mainToken : raisedToken, outputToken: sell ? raisedToken : mainToken };
  const intent = buildBscInternalAggregatorIntent({
    profile: BSC_INTERNAL_MARKET_AGGREGATOR_PROFILE, match,
    inputToken: context.inputToken, outputToken: context.outputToken,
    actualRaisedTokenAddress: raised, quoteSide: 'exactIn', openFourAntiSniperEnabled: false,
    capabilityRevision: buildOpenFourCapabilityRevision({ chainId: 56, match, runtime }),
  })!;
  return { context, match, intent };
}

describe('OpenFour official token tax and detail reads', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.multicall.mockResolvedValue([success(runtime), success(snapshot), success(300n), success(300n)]);
    mocks.readContract.mockResolvedValue({ curveQuote: 10000n, totalFee: 399n });
    mocks.transferable.mockResolvedValue(undefined);
  });

  it.each([false, true])('keeps official token rates separate from the aggregate fee (sell=%s)', async (sell) => {
    const request = input(sell);
    const details = await loadBscInternalAggregatorDetails(request);
    expect(details).toMatchObject({ buyTaxBps: 300, sellTaxBps: 300, transferTaxBps: null, autoSlippageTaxBps: 300 });
    expect(resolveInternalTradeTax({ details, tokenIn: request.context.inputToken, tokenOut: request.context.outputToken }))
      .toMatchObject({ main: { buyTaxBps: 300, sellTaxBps: 300 }, totalTaxBps: 300 });
  });

  it('does not fill failed official getters with the helper aggregate fee', async () => {
    mocks.multicall.mockResolvedValue([success(runtime), success(snapshot), { status: 'failure' }, success(0n)]);
    const request = input();
    const details = await loadBscInternalAggregatorDetails(request);
    expect(details).toMatchObject({ buyTaxBps: null, sellTaxBps: 0 });
    expect(resolveInternalTradeTax({ details, tokenIn: request.context.inputToken, tokenOut: request.context.outputToken }))
      .toMatchObject({ main: { buyTaxBps: undefined, sellTaxBps: 0 }, totalTaxBps: undefined });
  });

  it('loads amount-independent details without estimating fees or repeating the initialization Vault probe', async () => {
    expect(await loadBscInternalAggregatorDetails(input())).toMatchObject({ buyTaxBps: 300, sellTaxBps: 300 });
    expect(mocks.readContract).not.toHaveBeenCalled();
    expect(mocks.transferable).not.toHaveBeenCalled();
  });
});
