import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeFunctionData, encodeAbiParameters, encodeErrorResult, type Address, type Hex } from 'viem';
import { METRIC_HOP } from '../../src/ecosystems/evm/domains/swap-aggregator/metric';
import { ROBINHOOD_WETH_ADDRESS, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getSwapRefreshIntervalMs } from '../../src/ecosystems/evm/config/quote-lifetime';
import { TAX_SIMULATOR_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/TaxSimulator';
import { pathRequestHash, transferRequestHash } from '../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-client';
import type { AggregatorDeployment, ExecutionPlan, RawAggregatorQuote } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { probeAggregatorPathTax, probeAggregatorTransferTax } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/tax-simulation';

const mocks = vi.hoisted(() => ({ call: vi.fn(), quote: vi.fn(), config: vi.fn() }));
vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({ createPublicReadClient: () => ({ call: mocks.call }) }));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/tax-simulator-config', () => ({ getTaxSimulatorDeployment: mocks.config }));
vi.mock('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/quote-source', () => ({ createAggregatorModeQuoteSource: () => ({ quote: mocks.quote }) }));
const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
let revision = 0;
const deployment: AggregatorDeployment = { chainId: 4663, revision: 'main', contracts: {
  SwapExecutor: addr(1), CandidatePools: addr(2), FixedRouteQuoter: addr(3), PathQuoter: addr(4),
  UniswapV2Adapter: addr(5), UniswapV3Adapter: addr(6), UniswapV4Adapter: addr(7),
} };
function fixture(tokenIn: Address = ZERO_ADDRESS, exactOutput = false): RawAggregatorQuote {
  const plan: ExecutionPlan = { feeNode: 1n, segments: [{ fundingAmount: 1000n, amountInMax: 1000n, amountOut: 500n,
    segment: { adapter: addr(7), params: { tokens: [tokenIn, addr(8)], recipient: addr(9), hopData: ['0x1234'], context: '0x5678' } } }] };
  return { kind: 'swap-aggregator-v1', deployment, context: { chainId: 4663, account: addr(9),
    inputToken: { chainId: 4663, address: tokenIn, symbol: 'INPUT', decimals: 18 },
    outputToken: { chainId: 4663, address: addr(8), symbol: 'OUTPUT', decimals: 18 },
    quoteSide: exactOutput ? 'exactOut' : 'exactIn', payAmount: '1', receiveAmount: '1', slippageBps: 100, feeMode: 'FROM_INPUT' },
  quoteContext: { recipient: addr(9), finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 },
  quote: { amountIn: 1000n, amountOut: 500n, feeToken: addr(0), feeAmount: 8n, plan },
  request: { tokenIn, tokenOut: addr(8), recipient: addr(9), amount: 1000n, limit: 490n, plan },
  routeHash: `0x${'12'.repeat(32)}`, createdAt: Date.now(), evaluationComplete: true, prunedByK: false, liquidityFiltered: true, depthFiltered: true };
}
const signal = () => new AbortController().signal;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.config.mockReturnValue({ chainId: 4663, revision: `tax-${++revision}`, address: addr(10), executor: addr(1), quoter: addr(3), nativeSampleAmount: '1000' });
  mocks.quote.mockResolvedValue({ raw: fixture() });
  mocks.call.mockImplementation(async ({ data }: { data: Hex }) => {
    const decoded = decodeFunctionData({ abi: TAX_SIMULATOR_ABI, data });
    if (decoded.functionName === 'simulatePathTax') {
      throw { data: encodeErrorResult({ abi: TAX_SIMULATOR_ABI, errorName: 'PathTaxResult', args: [pathRequestHash(decoded.args[0]),
        { expectedInput: 1000n, expectedOutput: 500n, deductionBps: 200n,
          actual: { inputDebited: 1000n, inputRefundReceived: 0n, amountInSpent: 1000n, amountOutReceived: 490n, feeToken: addr(0), feeReceived: 8n, refunds: [] } }] }) };
    }
    if (decoded.functionName === 'simulateTransferTax') {
      throw { data: encodeErrorResult({ abi: TAX_SIMULATOR_ABI, errorName: 'TransferTaxResult', args: [transferRequestHash(decoded.args[0]),
        { acquired: 1000n, sent: 100n, received: 100n, taxBps: 0n }] }) };
    }
    throw new Error('unexpected method');
  });
});
afterEach(() => vi.restoreAllMocks());

describe('mode path base tax integration', () => {
  it('preserves a Metric fixed leg and its extension payload in the generic tax request', async () => {
    const raw = fixture(ROBINHOOD_WETH_ADDRESS), segment = raw.quote.plan.segments[0].segment;
    const hop = encodeAbiParameters(METRIC_HOP, [{ pool: addr(78), extensionData: '0xabcdef' }]);
    segment.adapter = addr(77);segment.params.hopData = [hop];
    expect(await probeAggregatorPathTax(raw, signal())).toEqual({ source: 'path-simulation', bps: 200 });
    const decoded = decodeFunctionData({ abi: TAX_SIMULATOR_ABI, data: mocks.call.mock.calls[0][0].data });
    if (decoded.functionName !== 'simulatePathTax') throw new Error('Unexpected tax method');
    expect(decoded.args?.[0]).toMatchObject({ plan: { segments: [{ segment: { params: { hopData: [hop] } } }] } });
    expect(decoded.args?.[0].plan.segments[0].segment.adapter.toLowerCase()).toBe(addr(77));
    expect(mocks.quote).not.toHaveBeenCalled();
  });
  it.each([false, true])('uses the fixed directed route for an uncompensated EI reference sample (user EO=%s)', async (eo) => {
    const raw = fixture(ZERO_ADDRESS, eo), before = structuredClone(raw);
    expect(await probeAggregatorPathTax(raw, signal())).toEqual({ source: 'path-simulation', bps: 200 });
    expect(mocks.quote).not.toHaveBeenCalled();
    const decoded = decodeFunctionData({ abi: TAX_SIMULATOR_ABI, data: mocks.call.mock.calls[0][0].data });
    expect(decoded.functionName).toBe('simulatePathTax');
    expect(decoded.args?.[0]).toMatchObject({ exactOutput: false, amountOut: 0n, gasLimit: 20000000n,
      funding: { nativeAmount: 1000n, plan: { segments: [] } }, plan: { feeNode: 1n, segments: [{ fundingAmount: 0n, amountInMax: 0n, amountOut: 0n,
        segment: { adapter: addr(7), params: { tokens: [ZERO_ADDRESS, addr(8)], hopData: ['0x1234'], context: '0x' } } }] } });
    expect(raw).toEqual(before);
  });

  it('wraps native funding directly without discovering a route for wrapped input', async () => {
    await probeAggregatorPathTax(fixture(ROBINHOOD_WETH_ADDRESS), signal());
    expect(mocks.quote).not.toHaveBeenCalled();
    const decoded = decodeFunctionData({ abi: TAX_SIMULATOR_ABI, data: mocks.call.mock.calls[0][0].data });
    expect(decoded.args?.[0]).toMatchObject({ funding: { plan: { segments: [{ segment: { adapter: ZERO_ADDRESS,
      params: { tokens: [ZERO_ADDRESS, ROBINHOOD_WETH_ADDRESS] } } }] } } });
  });

  it('shares non-native funding between path and transfer probes and caches the fixed sample across amount changes', async () => {
    const raw = fixture(addr(20));
    const samples = await Promise.all([probeAggregatorPathTax(raw, signal()), probeAggregatorPathTax(raw, signal()),
      probeAggregatorTransferTax(deployment, raw.context.inputToken, addr(9))]);
    expect(samples).toEqual([{ source: 'path-simulation', bps: 200 }, { source: 'path-simulation', bps: 200 }, 0]);
    expect(mocks.quote).toHaveBeenCalledOnce();
    expect(mocks.call).toHaveBeenCalledTimes(2);
    raw.context.payAmount = '10';
    raw.quote.plan = { ...raw.quote.plan, segments: raw.quote.plan.segments.map((s) => ({ ...s, fundingAmount: 10000n, amountInMax: 10000n })) };
    await probeAggregatorPathTax(raw, signal());
    expect(mocks.call).toHaveBeenCalledTimes(2);
  });

  it('isolates account, direction, route and deployment and expires unavailable results', async () => {
    const raw = fixture();
    const time = vi.spyOn(Date, 'now').mockReturnValue(100000);
    mocks.call.mockRejectedValueOnce(new Error('out of gas'));
    expect(await probeAggregatorPathTax(raw, signal())).toBeUndefined();
    expect(await probeAggregatorPathTax(raw, signal())).toBeUndefined();
    expect(mocks.call).toHaveBeenCalledOnce();
    time.mockReturnValue(100000 + getSwapRefreshIntervalMs(4663, 'dynamicTax') + 1);
    expect(await probeAggregatorPathTax(raw, signal())).toEqual({ source: 'path-simulation', bps: 200 });
    raw.context.account = addr(11);await probeAggregatorPathTax(raw, signal());
    raw.context.quoteSide = 'exactOut';await probeAggregatorPathTax(raw, signal());
    raw.quote.plan = { ...raw.quote.plan, feeNode: 0n };await probeAggregatorPathTax(raw, signal());
    raw.deployment = { ...deployment, revision: 'next' };await probeAggregatorPathTax(raw, signal());
    expect(mocks.call).toHaveBeenCalledTimes(6);
  });

  it('does not poison shared work when one consumer is cancelled', async () => {
    const raw = fixture(addr(20)), controller = new AbortController();
    let finish!: (value: { raw: RawAggregatorQuote }) => void;
    mocks.quote.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const first = probeAggregatorPathTax(raw, controller.signal).catch((error) => error);
    const second = probeAggregatorPathTax(raw, signal());
    controller.abort();finish({ raw: fixture() });
    expect(await first).toMatchObject({ name: 'AbortError' });
    expect(await second).toEqual({ source: 'path-simulation', bps: 200 });
    expect(mocks.quote).toHaveBeenCalledOnce();expect(mocks.call).toHaveBeenCalledOnce();
  });

  it('does not sample with a missing helper deployment or a mismatched token chain', async () => {
    const raw = fixture();raw.context.inputToken.chainId = 56;
    expect(await probeAggregatorPathTax(raw, signal())).toBeUndefined();
    mocks.config.mockReturnValueOnce(undefined);
    expect(await probeAggregatorPathTax(fixture(), signal())).toBeUndefined();
    expect(mocks.quote).not.toHaveBeenCalled();expect(mocks.call).not.toHaveBeenCalled();
  });
});
