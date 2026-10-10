import { describe, expect, it, vi } from 'vitest';
import { getCreate2Address, type Address, type Hex } from 'viem';
import { computeV2PoolAddress, computeV3PoolAddress, orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { localPairScope, mergedPairConnections } from '../../src/ecosystems/evm/domains/swap-aggregator/local-pair-scope';
import { createStaticDiscoveryCache } from '../../src/ecosystems/evm/domains/swap-aggregator/static-discovery-cache';

vi.mock('viem', async (original) => {
  const actual = await original<typeof import('viem')>();
  return { ...actual, getCreate2Address: vi.fn(actual.getCreate2Address) };
});
const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const hash = `0x${'12'.repeat(32)}` as Hex;

describe('deterministic discovery structures', () => {
  it('reuses address calculations, isolates protocol/factory/hash/fee and does not claim existence', () => {
    const v2 = computeV2PoolAddress(a(10), a(1), a(2), hash);
    const v3 = computeV3PoolAddress(a(10), a(1), a(2), 500, hash);
    const calls = vi.mocked(getCreate2Address).mock.calls.length;
    expect(computeV2PoolAddress(a(10), a(2), a(1), hash)).toBe(v2);
    expect(computeV3PoolAddress(a(10), a(2), a(1), 500, hash)).toBe(v3);
    expect(getCreate2Address).toHaveBeenCalledTimes(calls);
    const variants = [v2, v3, computeV2PoolAddress(a(11), a(1), a(2), hash),
      computeV2PoolAddress(a(10), a(1), a(2), `0x${'34'.repeat(32)}`),
      computeV3PoolAddress(a(10), a(1), a(2), 3000, hash)];
    expect(new Set(variants).size).toBe(variants.length);
    expect(variants.every((v) => /^0x[0-9a-f]{40}$/i.test(v))).toBe(true);
  });
  it('bounds memory and recomputes an evicted value instead of dropping it', () => {
    const memo = createStaticDiscoveryCache<string>(2), build = vi.fn((v: string) => v);
    const get = (key: string) => memo(key, () => build(key));
    expect([get('a'), get('b'), get('a'), get('c'), get('b')]).toEqual(['a', 'b', 'a', 'c', 'b']);
    expect(build.mock.calls.map(([key]) => key)).toEqual(['a', 'b', 'c', 'b']);
    const fail = vi.fn((): string => { throw Error('invalid config'); });
    expect(() => memo('bad', fail)).toThrow('invalid config');
    expect(() => memo('bad', fail)).toThrow('invalid config');
    expect(fail).toHaveBeenCalledTimes(2);
  });
  it('shares allowed scopes but updates them after base/hot/wrapped/blocked changes', () => {
    const graph = localPairScope(a(1), a(5), [a(2)], [a(3), a(4)], a(9));
    expect(localPairScope(a(5), a(1), [a(2), a(2)], [a(4), a(3)], a(9))).toBe(graph);
    expect(graph.allowed(a(1), a(77))).toBe(false);
    expect(graph.allowed(a(1), a(1))).toBe(false);
    expect(graph.allowed(a(3), a(4))).toBe(false);
    expect(localPairScope(a(1), a(5), [a(2), a(3)], [a(3), a(4)], a(9)).allowed(a(3), a(4))).toBe(true);
    expect(localPairScope(a(1), a(5), [a(2)], [a(3), a(4), a(6)], a(9)).allowed(a(1), a(6))).toBe(true);
    expect(localPairScope(a(1), a(5), [a(2)], [a(3), a(4)], a(8))).not.toBe(graph);
    expect(localPairScope(a(1), a(5), [a(2)], [a(3), a(4)], a(9), [a(3)]).allowed(a(1), a(3))).toBe(false);
  });
  it.each([[], [a(1)], [a(2), a(3)], [a(9)]].map((blocked) => ({ blocked })))('matches the prior enumerated scope with exclusions $blocked', ({ blocked }) => {
    const common = [a(0), a(2)], hot = [a(3), a(4)], wrapped = a(9);
    const scope = localPairScope(a(1), a(5), common, hot, wrapped, blocked);
    const normalize = (x: Address) => x === a(0) ? wrapped : x;
    const bases = common.map(normalize), endpoints = [a(1), a(5)], expected = new Set<string>();
    for (const x of scope.currencies) for (const y of scope.currencies) {
      if (x !== y && [x, y].some((t) => bases.includes(t) || endpoints.includes(t))) expected.add(orderedTokens(x, y).join(':'));
    }
    for (const x of [a(0), ...scope.currencies, ...blocked, a(77)]) for (const y of [a(0), ...scope.currencies, ...blocked, a(77)]) {
      expect(scope.allowed(x, y)).toBe(expected.has(orderedTokens(normalize(x), normalize(y)).join(':')));
    }
  });
  it('matches full predicate pairing including native aliases and invalidates on changed source evidence', () => {
    const currencies = [a(0), a(1), a(2), a(3), a(4), a(5), a(9)];
    const local = localPairScope(a(1), a(5), [a(2)], [a(3), a(4)], a(9));
    const source = new Set([orderedTokens(a(3), a(4)).join(':')]);
    const graph = mergedPairConnections(currencies, source, a(9), local);
    expect(mergedPairConnections([...currencies], new Set(source), a(9), local)).toBe(graph);
    const normal = (x: Address) => x === a(0) ? a(9) : x;
    const allowed = (x: Address, y: Address) => source.has(orderedTokens(normal(x), normal(y)).join(':')) || local.allowed(x, y);
    expect(graph.pairs).toEqual(currencies.flatMap((x, i) => currencies.slice(i + 1).filter((y) => allowed(x, y)).map((y) => [x, y])));
    for (const x of currencies) expect(graph.targets(x)).toEqual(currencies.filter((y) => allowed(x, y)));
    source.clear();
    expect(graph.allowed(a(3), a(4))).toBe(true);
    expect(mergedPairConnections(currencies, source, a(9), local).allowed(a(3), a(4))).toBe(false);
    const onlySource = mergedPairConnections(currencies, source, a(9));
    expect(onlySource.pairs).toHaveLength(0);
  });
  it('looks up targets regardless of address casing', () => {
    const lower = a(171), mixed = lower.toUpperCase().replace('0X', '0x') as Address;
    const graph = mergedPairConnections([mixed, a(2)], new Set([orderedTokens(lower, a(2)).join(':')]), a(9));
    expect(graph.targets(lower)).toEqual([a(2)]);
    expect(graph.targets(mixed)).toEqual([a(2)]);
  });
});
