import { beforeEach, expect, it, vi } from 'vitest';
import { createBscMarketDetailsBinding } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-market-details';
import { loadBscInternalAggregatorDetails } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-details';
import { buildInternalCapabilityRevision } from '../../src/ecosystems/evm/domains/quotes/internal/internal-execution';
import { getFourMemeContracts } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts';
import type { BscInternalAggregatorIntent } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import type { FourMemeTokenInfo } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-token-info';

const rpc = vi.hoisted(() => ({ readContract: vi.fn(), multicall: vi.fn() }));
vi.mock('../../src/ecosystems/evm/domains/quotes/internal/internal-public-client', () => ({ createInternalPublicClient: () => rpc }));
const main = { chainId: 56, address: '0x1111111111111111111111111111111111111111' as const, symbol: 'MAIN', decimals: 18 };
const raised = { ...main, address: '0x2222222222222222222222222222222222222222' as const, symbol: 'RAISED', decimals: 6 };
const tokenInfo: FourMemeTokenInfo = [main.address, raised.address, 0n, 100n, 100n, 1_000_000n, 0n, 99n, 10_000n, 0n, 0n, 0n, 0n];
const contracts = getFourMemeContracts(56)!;
const match = { kind: 'fourmeme' as const, mainTokenAddress: main.address, raisedTokenAddress: raised.address, isSell: false };
const intent: BscInternalAggregatorIntent = { chainId: 56, kind: 'fourmeme', mainTokenAddress: main.address, actualRaisedTokenAddress: raised.address,
  provider: 'bsc-internal-aggregator-v1', quoteSide: 'exactIn', selectedInputTokenAddress: raised.address, selectedOutputTokenAddress: main.address,
  nativeIn: false, nativeOut: false, quoteParamTokenInAddress: raised.address, quoteParamTokenOutAddress: main.address,
  routeInputTokenAddress: raised.address, routeOutputTokenAddress: main.address, settlementRouteTokenAddress: raised.address,
  venueKey: `0x${'0'.repeat(64)}`, adapterData: '0x', adapterDataHash: `0x${'0'.repeat(64)}`,
  quoteEngineAddress: main.address, swapExecutorAddress: main.address, approvalSpenderAddress: main.address,
  capabilityRevision: buildInternalCapabilityRevision({ kind: 'fourmeme', contract: contracts.contract!, helper: contracts.helper!,
    mainTokenAddress: main.address, actualRaisedTokenAddress: raised.address, status: 0n, templateOrVersion: 0n }),
  configVersion: 'fixture', adapterAddress: main.address, direction: 'buy',
};

beforeEach(() => { vi.clearAllMocks(); rpc.readContract.mockResolvedValue(tokenInfo); });

it('reuses validated initialization fields on first load, then reads live state on refresh', async () => {
  const binding = createBscMarketDetailsBinding({ tokenIn: raised, tokenOut: main, match, intent,
    initialReads: { 'fourmeme.tokenInfo': tokenInfo, 'allowance.account': 999n } });
  const signal = new AbortController().signal;
  const first = await binding.load({ chainId: 56, tokenIn: raised, tokenOut: main }, signal);
  expect(rpc.readContract).not.toHaveBeenCalled();
  expect(first.details[0]).toMatchObject({ progressRate: 0.01, availableAmount: '99', raisedAmount: '10000', saleRaisedAmount: '1000000' });
  expect(first).not.toHaveProperty('allowance');
  const sell = await binding.load({ chainId: 56, tokenIn: main, tokenOut: raised }, signal);
  expect(rpc.readContract).toHaveBeenCalledOnce();
  expect(sell.taxPolicy?.tokens[main.address].sellTaxBps).toBe(0);
});

it('clears obsolete fields after confirmed capability change, but propagates RPC failures for cache retention', async () => {
  const binding = createBscMarketDetailsBinding({ tokenIn: raised, tokenOut: main, match, intent });
  const changed = [...tokenInfo]; changed[12] = 1n;
  rpc.readContract.mockResolvedValueOnce(changed);
  const result = await binding.load({ chainId: 56, tokenIn: raised, tokenOut: main }, new AbortController().signal);
  expect(result).toMatchObject({ status: 'unavailable', details: [] });
  expect(result.taxPolicy?.id).toContain('unavailable');
  rpc.readContract.mockRejectedValueOnce(new Error('network failure'));
  await expect(binding.load({ chainId: 56, tokenIn: raised, tokenOut: main }, new AbortController().signal)).rejects.toThrow('network failure');
});

it('does not accept another chain or let an aborted binding start a read', async () => {
  expect(() => createBscMarketDetailsBinding({ tokenIn: { ...raised, chainId: 4663 }, tokenOut: main, match, intent })).toThrow('CHAIN_MISMATCH');
  const binding = createBscMarketDetailsBinding({ tokenIn: raised, tokenOut: main, match, intent });
  const controller = new AbortController(); controller.abort();
  await expect(binding.load({ chainId: 56, tokenIn: raised, tokenOut: main }, controller.signal)).rejects.toThrow();
  expect(rpc.readContract).not.toHaveBeenCalled();
});

it('preserves the direct legacy loader contract for existing domain consumers', async () => {
  const result = await loadBscInternalAggregatorDetails({ context: { chainId: 56, inputToken: raised, outputToken: main }, match, intent });
  expect(result.progressRate).toBe(1);
  expect(result.kind).toBe('fourmeme');
});
