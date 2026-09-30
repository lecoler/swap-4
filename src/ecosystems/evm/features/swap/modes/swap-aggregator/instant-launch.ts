import { type Address, type Hex } from 'viem';
import { createPublicReadClient } from '../../../../domains/rpc/public-read-client';
import { ROBINHOOD_INSTANT_SOURCES } from './config/instant-launch';
import { readInstantEvidence, type InstantEvidence } from './instant-launch-evidence';
interface State { at: number;pending?: Promise<void>;evidence?: InstantEvidence;source: number;ends: Map<string, bigint | undefined> }
const states = new Map<string, State>();
export function instantLaunchBrand(chainId:number, manager:Address, poolId:Hex, token:Address, tickSpacing:number) {
  if (chainId !== 4663) return undefined;
  const sources = ROBINHOOD_INSTANT_SOURCES.filter((s) => s.manager.toLowerCase() === manager.toLowerCase() && s.tickSpacing === tickSpacing);
  if (!sources.length) return undefined;
  const key = `${chainId}:${manager.toLowerCase()}:${poolId}`;
  let state = states.get(key);if (!state) { state = { at: 0, source: 0, ends: new Map() };states.set(key, state); }
  while (states.size > 64)states.delete(states.keys().next().value!);
  const old = state.evidence;
  if (!state.pending && Date.now() - state.at > 30_000) {
    state.at = Date.now();
    const value = state, client = createPublicReadClient(chainId);
    const read = (method:string, params:unknown[]) => client.request({ method, params } as never) as Promise<unknown>;
    const task = (async () => {
      if (value.evidence) {
        const block = await read('eth_getBlockByNumber', [value.evidence.blockNumber, false]) as { hash: Hex } | null;
        if (block?.hash === value.evidence.blockHash) return;
        value.evidence = undefined;value.ends.clear();value.source = 0;
      }
      const head = BigInt(await read('eth_blockNumber', []) as Hex) - 12n;
      // At most two history pages per refresh, completely independent of quote success/latency.
      for (let i = 0;i < Math.min(2, sources.length);i++) {
        const source = sources[value.source++ % sources.length], has = value.ends.has(source.strategy);
        const end = has ? value.ends.get(source.strategy) : head;if (end === undefined) continue;
        const result = await readInstantEvidence(read, chainId, source, token, end, poolId);
        value.ends.set(source.strategy, result.next);
        if (result.evidence) { value.evidence = result.evidence;return; }
      }
    })().catch(() => undefined).finally(() => { value.pending = undefined; });
    value.pending = task;
  }
  return old ? { label: 'Pools Instant（Uniswap V4）', icon: '/assets/pools/pools-instant.webp' } : undefined;
}
