import { describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, isAddress, keccak256, parseAbi, parseAbiParameters, type Address, type Hex } from 'viem';
import { decodeInstantEvidence, readInstantEvidence, type InstantSource } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/instant-launch-evidence';
import { ROBINHOOD_INSTANT_SOURCES } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/instant-launch';

const address = (n:number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const hash = (n:number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const token = address(40);
const source:InstantSource = { strategy: address(1), manager: address(2), fromBlock: 100n, tickSpacing: 25 };
const key = { currency0: address(0), currency1: token, fee: 2500, tickSpacing: 25, hooks: address(0) };
const keyAbi = parseAbiParameters('(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)');
const poolId = keccak256(encodeAbiParameters(keyAbi, [key]));
const abi = parseAbi(['event TokenLaunched(bytes32 indexed poolId,address indexed token,address indexed finalPositionRecipient,(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key)']);
const log = { address: source.strategy, topics: encodeEventTopics({ abi, eventName: 'TokenLaunched', args: { poolId, token, finalPositionRecipient: address(9) } }) as Hex[],
  data: encodeAbiParameters(keyAbi, [key]), blockNumber: '0xc8' as Hex, blockHash: hash(80), transactionHash: hash(81) };

describe('Pools Instant official evidence', () => {
  it('binds the configured official emitter, chain and manager to the exact pool identity', () => {
    const evidence = decodeInstantEvidence(log, 4663, source, token, poolId);
    expect(evidence).toMatchObject({ chainId: 4663, manager: source.manager, strategy: source.strategy, token, poolId });
    expect(decodeInstantEvidence(log, 4663, { ...source, manager: address(3) }, token, poolId)?.manager).toBe(address(3));
    expect(ROBINHOOD_INSTANT_SOURCES.every((s) => isAddress(s.strategy) && isAddress(s.manager))).toBe(true);
    expect(new Set(ROBINHOOD_INSTANT_SOURCES.map((s) => s.strategy)).size).toBe(ROBINHOOD_INSTANT_SOURCES.length);
  });
  it('rejects a copied event, wrong token/key, removed log and predeployment history', () => {
    for (const invalid of [
      { ...log, address: address(11) }, { ...log, removed: true }, { ...log, blockNumber: '0x1' as Hex },
      { ...log, data: encodeAbiParameters(keyAbi, [{ ...key, fee: 500 }]) },
    ]) expect(decodeInstantEvidence(invalid, 4663, source, token, poolId)).toBeUndefined();
    expect(decodeInstantEvidence(log, 4663, source, address(41), poolId)).toBeUndefined();
    expect(decodeInstantEvidence(log, 4663, source, token, hash(42))).toBeUndefined();
    expect(decodeInstantEvidence(log, 4663, { ...source, tickSpacing: 60 }, token, poolId)).toBeUndefined();
  });
  it('requires a successful receipt with the same block and exact event', async () => {
    for (const receipt of [null, { status: '0x0', blockHash: log.blockHash, logs: [log] },
      { status: '0x1', blockHash: hash(82), logs: [log] }, { status: '0x1', blockHash: log.blockHash, logs: [] }]) {
      const read = vi.fn().mockResolvedValueOnce([log]).mockResolvedValueOnce(receipt);
      expect((await readInstantEvidence(read, 4663, source, token, 1000n, poolId)).evidence).toBeUndefined();
    }
    const read = vi.fn().mockResolvedValueOnce([log]).mockResolvedValueOnce({ status: '0x1', blockHash: log.blockHash, logs: [log] });
    expect((await readInstantEvidence(read, 4663, source, token, 1000n, poolId)).evidence?.poolId).toBe(poolId);
    expect(read.mock.calls.map(([method]) => method)).toEqual(['eth_getLogs', 'eth_getTransactionReceipt']);
  });
  it('returns a resumable bounded history page without scanning until a match', async () => {
    const read = vi.fn().mockResolvedValue([]);
    const result = await readInstantEvidence(read, 4663, source, token, 20_000_000n, poolId);
    expect(result).toEqual({ evidence: undefined, next: 10_000_000n });
    expect(read).toHaveBeenCalledTimes(1);
    const query = read.mock.calls[0][1][0];
    expect(BigInt(query.toBlock) - BigInt(query.fromBlock) + 1n).toBe(10_000_000n);
    expect(query.address).toBe(source.strategy);expect(query.topics[1]).toBe(poolId);
  });
});
