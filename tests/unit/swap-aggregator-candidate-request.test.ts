import { describe, expect, it } from 'vitest';
import { getAddress } from 'viem';
import { createDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { discoverCandidatePools, type DepthBatchReader } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-discovery';
import { robinhoodHookData } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/hooks';
import { ROBINHOOD_AGGREGATOR_SOURCES, ROBINHOOD_POOL_INIT_CODE_HASHES } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/sources';
import type { Boundary } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { ROBINHOOD_HOT_TOKENS } from '../../src/ecosystems/evm/config/profiles/robinhood/tokens';
import { robinhoodRequiredBoundaries } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/required-pools';
import { robinhoodV4TemplatesForPair } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/v4-template-policy';

const zero = '0x0000000000000000000000000000000000000000';
const input = '0x0000000000000000000000000000000000000001';
const bridge = '0x0000000000000000000000000000000000000002';
const output = '0x0000000000000000000000000000000000000003';
const pool = '0x0000000000000000000000000000000000000004';
const readEmpty: DepthBatchReader = async (_protocol, _source, ids) => [ids.map(() => 0n), ids.map(() => 0)];
const last: Boundary = {
  enabled: true, internalMarket: false, tokenIn: bridge, tokenOut: output, adapter: zero, data: '0x',
  pool: { protocol: 0, source: pool, reader: zero, pool, sourceIndex: 0n,
    key: { currency0: bridge, currency1: output, fee: 0, tickSpacing: 0, hooks: zero } },
};

describe('aggregator candidate request', () => {
  it('preserves explicit frontend hookData and only defaults missing entries to empty bytes', () => {
    const hook = '0xf40e58b64b0982571ab67976e731d71bacca90c0';
    expect(robinhoodHookData(getAddress(hook), { [hook]: '0x123456' })).toBe('0x123456');
    expect(robinhoodHookData(hook, { [hook]: '0x' })).toBe('0x');
    expect(robinhoodHookData(pool, { [hook]: '0x123456' })).toBe('0x');
  });
  it('uses four common-side defaults and only applies custom Hooks to their configured hot pair', () => {
    const ai = '0x2e8c31162b855a2ffa90f6f8634643ad6f111e18';
    const source = ROBINHOOD_AGGREGATOR_SOURCES.v4Sources[0];
    const selected = robinhoodV4TemplatesForPair(source, zero, ai);
    expect(selected.filter((t) => t.hooks === zero)).toEqual(source.templates);
    expect(selected).toContainEqual({ fee: 8388608, tickSpacing: 200, hooks: '0x594e8e6281edf2d363a0293a50004cf868e7a080' });
    expect(robinhoodV4TemplatesForPair(source, ai, zero)).toEqual(selected);
    expect(robinhoodV4TemplatesForPair(source, zero, output)).toEqual(source.templates);
    expect(robinhoodV4TemplatesForPair({ ...source, manager: pool }, zero, ai)).toEqual(source.templates);
    expect(robinhoodV4TemplatesForPair(source, input, ai)).toEqual([]);
    expect(robinhoodV4TemplatesForPair(source, ai, output)).toEqual([]);
    const usdg = '0x5fC5360D0400a0fd4f2AF552Add042D716F1D168';
    expect(robinhoodV4TemplatesForPair(source, ai, usdg).filter((t) => t.hooks === zero)).toEqual(source.templates);
    const nvda = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
    expect(robinhoodV4TemplatesForPair(source, ai, nvda)).toEqual([
      { fee: 8388608, tickSpacing: 8, hooks: '0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544' },
    ]);
    expect(robinhoodV4TemplatesForPair(source, zero, nvda)).toEqual(source.templates);
    expect(source.templates).toHaveLength(4);
  });
  it('keeps original endpoints while binding STANDARD buys and sells to its settlement-capable pool', async () => {
    const standard = '0x88ad8ddf1e3898412146a534538d418c6f8a9062';
    const buy = await discoverCandidatePools(createDiscoveryRequest(4663, input, standard), readEmpty, robinhoodRequiredBoundaries(input, standard));
    expect(buy).toMatchObject({ tokenIn: input, tokenOut: standard });
    expect(buy.last).toMatchObject({ tokenIn: zero, tokenOut: standard });
    const sell = robinhoodRequiredBoundaries(standard, output);
    expect(sell.first).toMatchObject({ tokenIn: standard, tokenOut: zero });
    expect(sell.last).toBeUndefined();
    expect(robinhoodHookData(sell.first!.pool.key.hooks)).toBe('0x');
    expect(robinhoodRequiredBoundaries(input, output)).toEqual({ first: undefined, last: undefined });
  });

  it('keeps domain defaults at four hops with base intermediates without adding the hot list', () => {
    const request = createDiscoveryRequest(4663, input, output);
    expect(ROBINHOOD_HOT_TOKENS).toHaveLength(44);
    expect(request.intermediates).toHaveLength(2);
    expect(request.intermediates.map((token) => token.toLowerCase())).toEqual([zero, '0x5fc5360d0400a0fd4f2af552add042d716f1d168']);
    expect(request.maxHops).toBe(4n);
    expect(new Set(request.intermediates).size).toBe(request.intermediates.length);
    expect(request).toMatchObject({ tokenIn: input, tokenOut: output });
  });

  it('keeps original endpoints separately from a fixed last leg', async () => {
    const request = createDiscoveryRequest(4663, input, output, { intermediates: [], maxHops: 2n });
    const candidates = await discoverCandidatePools(request, readEmpty, { last });
    expect(candidates).toMatchObject({ tokenIn: input, tokenOut: output, maxHops: 2n });
    expect(candidates.last).toMatchObject({ tokenIn: bridge, tokenOut: output });
    expect(request.intermediates).toEqual([]);
    expect(request.tokenIn).toBe(input);
  });

  it('retains the fixed internal leg without changing the full trade', async () => {
    const request = createDiscoveryRequest(4663, input, output);
    const candidates = await discoverCandidatePools(request, readEmpty, { initCodeHashes: ROBINHOOD_POOL_INIT_CODE_HASHES, last: { ...last, internalMarket: true, adapter: pool, data: '0x01' } });
    expect(candidates).toMatchObject({ tokenIn: input, tokenOut: output });
    expect(candidates.first).toMatchObject({ enabled: false });
    expect(candidates.last).toMatchObject({ internalMarket: true, tokenIn: bridge, tokenOut: output, adapter: pool, data: '0x01' });
  });

  it('includes all configured factories and uses empty hookData for built-in and custom hooks', () => {
    const request = createDiscoveryRequest(4663, input, output);
    expect(request.v2Sources).toEqual(ROBINHOOD_AGGREGATOR_SOURCES.v2Sources);
    expect(request.v3Sources).toEqual(ROBINHOOD_AGGREGATOR_SOURCES.v3Sources);
    expect(request.v4Sources).toHaveLength(ROBINHOOD_AGGREGATOR_SOURCES.v4Sources.length);
    for (const source of request.v4Sources) for (const template of source.templates) {
      expect(robinhoodHookData(template.hooks)).toBe('0x');
    }
    expect(robinhoodHookData(pool)).toBe('0x');
  });
});
