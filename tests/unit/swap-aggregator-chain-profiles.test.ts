import { describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chain-addresses';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { getAggregatorCoreDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments';
import { AggregatorClient, bindCandidatePools } from '../../src/ecosystems/evm/domains/swap-aggregator/client';
import { MarketClient } from '../../src/ecosystems/evm/domains/swap-aggregator/market-client';
import { createEthereumMarketConfig } from '../../src/ecosystems/evm/domains/swap-aggregator/config/ethereum-markets';
import { computeV2PoolAddress, computeV3PoolAddress } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { ordinaryClassification } from '../../src/ecosystems/evm/domains/swap-aggregator/ordinary-classification';
import { ETHEREUM_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/ethereum';
import { isAggregatorChain } from '../../src/ecosystems/evm/domains/swap-aggregator/chain-support';
import { getCommonTokens } from '../../src/ecosystems/evm/domains/tokens/common-tokens';
import { runSelectionOrchestrator } from '../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator';
import type { Pool, AggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { MarketDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/market-types';

const eth = getAggregatorProfile(1), rh = getAggregatorProfile(4663), zero = ZERO_ADDRESS;
const usdc = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const base = getAggregatorCoreDeployment(4663)!;
const deployment: AggregatorDeployment = { ...base, chainId: 1, revision: 'ethereum-simulation' };
const pool: Pool = { protocol: 0, source: eth.sources.v2Sources[0].factory, reader: zero,
  pool: '0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc', sourceIndex: 0n,
  key: { currency0: usdc, currency1: eth.wrappedNative, fee: 0, tickSpacing: 0, hooks: zero } };
const prepare = { context: { recipient: base.contracts.PathQuoter, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
describe('chain-scoped aggregator integration', () => {
  it('enables verified deployments while preserving other live engines', () => {
    for (const chain of [1, 56, 196, 4663, 8453, 42161, 860621]) {
      expect(isAggregatorChain(chain)).toBe(true);
      expect(getAggregatorDeployment(chain)?.contracts.SwapExecutor).toBe('0x650942A36cB611a50a8d518af301bb5220fFFAbc');
    }
    expect(getAggregatorDeployment(1)?.contracts.UniswapV4Adapter).not.toBe(getAggregatorDeployment(4663)?.contracts.UniswapV4Adapter);
    for (const chain of [999999]) {
      expect(isAggregatorChain(chain)).toBe(false);
      expect(getAggregatorDeployment(chain)).toBeUndefined();
    }
    expect(ETHEREUM_EVM_CHAIN_REGISTRATION.loaders.tokenPrices).toBeTypeOf('function');
  });
  it('calculates canonical Ethereum addresses and uses only its own intermediate currencies', () => {
    const r = createDiscoveryRequest(1, zero, usdc);
    expect(r.wrappedNative).toBe(eth.wrappedNative);
    expect(r.maxHops).toBe(4n);
    expect(r.intermediates.map((a) => a.toLowerCase())).toContain(usdc);
    expect(r.intermediates).not.toContain(rh.wrappedNative);
    const v3 = eth.sources.v3Sources[0];
    expect(computeV2PoolAddress(pool.source, usdc, eth.wrappedNative, eth.initCodeHashes[pool.source.toLowerCase()]).toLowerCase()).toBe(pool.pool);
    expect(computeV3PoolAddress(v3.factory, usdc, eth.wrappedNative, 500, eth.initCodeHashes[v3.factory.toLowerCase()]).toLowerCase()).toBe('0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640');
  });
  it('rejects cross-chain factories and mismatched managers/readers before constructing adapter bindings', () => {
    expect(bindCandidatePools([pool], deployment, prepare)[0].adapter).toBe(deployment.contracts.UniswapV2Adapter);
    expect(() => bindCandidatePools([pool], base, prepare)).toThrow('SOURCE_UNSUPPORTED');
    expect(() => bindCandidatePools([{ ...pool, source: rh.sources.v2Sources[0].factory }], deployment, prepare)).toThrow('SOURCE_UNSUPPORTED');
    const v4 = eth.sources.v4Sources[0];
    const p4: Pool = { ...pool, protocol: 2, source: v4.manager, reader: v4.stateView,
      key: { ...pool.key, fee: 500, tickSpacing: 10, hooks: '0x0000000000000000000000000000000000000080' } };
    expect(bindCandidatePools([p4], deployment, prepare)[0].forwardHookData).toBe('0x');
    expect(() => bindCandidatePools([{ ...p4, reader: rh.sources.v4Sources[0].stateView }], deployment, prepare)).toThrow('SOURCE_UNSUPPORTED');
    expect(() => new AggregatorClient({ ...deployment, chainId: 999999 }, { call: vi.fn(), request: vi.fn() })).toThrow('CHAIN_UNSUPPORTED');
  });
  it('ordinary-only chains use no launchpad classification RPC and retain price capability', async () => {
    const config = createEthereumMarketConfig({ chainId: 1, executor: base.contracts.SwapExecutor, revision: 'test', contracts: {
      MarketLens: zero, PoolClassifier: zero, TokenPriceLens: zero,
    } } satisfies MarketDeployment);
    const call = vi.fn(), client = new MarketClient(config, { call, request: vi.fn() });
    expect(await client.classify([usdc])).toEqual([ordinaryClassification(usdc)]);
    expect(client.peek(usdc)).toEqual(ordinaryClassification(usdc));
    expect(call).not.toHaveBeenCalled();
    expect(config.sources).toEqual([]);
    expect(config.priceSources.wrappedNative).toBe(eth.wrappedNative);
  });
  it('uses the registered Ethereum selection capability without pool reads and preserves native wrapping', async () => {
    const tokens = getCommonTokens(1);
    const tokenIn = tokens.find((t) => t.address === zero)!;
    const tokenOut = tokens.find((t) => t.address.toLowerCase() === usdc)!;
    const execute = vi.fn(async () => ({ items: {}, values: {} }));
    expect(ETHEREUM_EVM_CHAIN_REGISTRATION.core.capabilities.poolDetection).toBe(true);
    const selected = await runSelectionOrchestrator({ chainId: 1, tokenIn, tokenOut, execute });
    expect(selected).toMatchObject({ mode: 'swap-aggregator', executionReady: true, recipientPolicy: 'custom', poolKinds: {} });
    expect(execute).toHaveBeenCalledOnce();
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ plan: expect.objectContaining({ items: [] }) }));
    const wrapped = tokens.find((t) => t.address.toLowerCase() === eth.wrappedNative.toLowerCase())!;
    expect(await runSelectionOrchestrator({ chainId: 1, tokenIn, tokenOut: wrapped, execute })).toMatchObject({ mode: 'native-wrap' });
  });
});
