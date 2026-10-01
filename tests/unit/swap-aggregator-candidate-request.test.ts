import { describe, expect, it } from 'vitest';
import { decodeFunctionData, encodeFunctionData, getAddress } from 'viem';
import { buildCandidateCall, createRobinhoodDiscoveryRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { CANDIDATES_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/CandidatePools';
import { robinhoodHookData } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/hooks';
import { ROBINHOOD_AGGREGATOR_SOURCES } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/sources';
import type { Boundary } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import { ROBINHOOD_HOT_TOKENS } from '../../src/ecosystems/evm/config/profiles/robinhood/tokens';
import { robinhoodRequiredBoundaries } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/required-pools';
import { robinhoodV4TemplatesForPair } from '../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/v4-template-policy';

const zero = '0x0000000000000000000000000000000000000000';
const input = '0x0000000000000000000000000000000000000001';
const bridge = '0x0000000000000000000000000000000000000002';
const output = '0x0000000000000000000000000000000000000003';
const pool = '0x0000000000000000000000000000000000000004';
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
  it('keeps original endpoints while binding STANDARD buys and sells to its settlement-capable pool', () => {
    const standard = '0x88ad8ddf1e3898412146a534538d418c6f8a9062';
    const buy = buildCandidateCall(createRobinhoodDiscoveryRequest(input, standard), robinhoodRequiredBoundaries(input, standard));
    const decoded = decodeFunctionData({ abi: CANDIDATES_ABI, data: encodeFunctionData({ abi: CANDIDATES_ABI, ...buy }) });
    expect(decoded.functionName).toBe('findCandidatesWithLastPool');
    expect(decoded.args?.[0]).toMatchObject({ tokenIn: input, tokenOut: getAddress(standard) });
    expect(decoded.args?.[1]).toMatchObject({ tokenIn: zero, tokenOut: getAddress(standard) });
    const sell = robinhoodRequiredBoundaries(standard, output);
    expect(sell.first).toMatchObject({ tokenIn: standard, tokenOut: zero });
    expect(sell.last).toBeUndefined();
    expect(robinhoodHookData(sell.first!.pool.key.hooks)).toBe('0x');
    expect(robinhoodRequiredBoundaries(input, output)).toEqual({ first: undefined, last: undefined });
  });

  it('keeps domain defaults at four hops with base intermediates without adding the hot list', () => {
    const request = createRobinhoodDiscoveryRequest(input, output);
    expect(ROBINHOOD_HOT_TOKENS).toHaveLength(44);
    expect(request.intermediates).toHaveLength(2);
    expect(request.intermediates.map((token) => token.toLowerCase())).toEqual([zero, '0x5fc5360d0400a0fd4f2af552add042d716f1d168']);
    expect(request.maxHops).toBe(4n);
    expect(new Set(request.intermediates).size).toBe(request.intermediates.length);
    expect(request).toMatchObject({ tokenIn: input, tokenOut: output });
  });

  it('encodes original endpoints separately from a fixed last leg', () => {
    const request = createRobinhoodDiscoveryRequest(input, output, { intermediates: [], maxHops: 2n });
    const call = buildCandidateCall(request, { last });
    const decoded = decodeFunctionData({ abi: CANDIDATES_ABI, data: encodeFunctionData({ abi: CANDIDATES_ABI, ...call }) });
    expect(decoded.functionName).toBe('findCandidatesWithLastPool');
    expect(decoded.args?.[0]).toMatchObject({ tokenIn: input, tokenOut: output, intermediates: [] });
    expect(decoded.args?.[1]).toMatchObject({ tokenIn: bridge, tokenOut: output });
    expect(request.tokenIn).toBe(input);
  });

  it('selects the internal boundary ABI without changing the full trade', () => {
    const request = createRobinhoodDiscoveryRequest(input, output);
    const call = buildCandidateCall(request, { last: { ...last, internalMarket: true, adapter: pool, data: '0x01' } });
    const decoded = decodeFunctionData({ abi: CANDIDATES_ABI, data: encodeFunctionData({ abi: CANDIDATES_ABI, ...call }) });
    expect(decoded.functionName).toBe('findCandidatesWithInternal');
    expect(decoded.args?.[0]).toMatchObject({ tokenIn: input, tokenOut: output });
    expect(decoded.args?.[1]).toMatchObject({ enabled: false });
    expect(decoded.args?.[2]).toMatchObject({ internalMarket: true, tokenIn: bridge, tokenOut: output });
  });

  it('includes all configured factories and uses empty hookData for built-in and custom hooks', () => {
    const request = createRobinhoodDiscoveryRequest(input, output);
    expect(request.v2Sources).toEqual(ROBINHOOD_AGGREGATOR_SOURCES.v2Sources);
    expect(request.v3Sources).toEqual(ROBINHOOD_AGGREGATOR_SOURCES.v3Sources);
    expect(request.v4Sources).toHaveLength(ROBINHOOD_AGGREGATOR_SOURCES.v4Sources.length);
    for (const source of request.v4Sources) for (const template of source.templates) {
      expect(robinhoodHookData(template.hooks)).toBe('0x');
    }
    expect(robinhoodHookData(pool)).toBe('0x');
  });
});
