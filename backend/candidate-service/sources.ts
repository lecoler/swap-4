import { Agent } from 'node:https';
import type { Address } from 'viem';
import { readTransit } from '../transit/transport.mjs';
import { extractPools } from '../transit/pools.mjs';
import { readPancake, extractPancakePools } from '../pancake/candidates.mjs';
import { parsePancakePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/pancake';
import { parseTransitPools, transitSample } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/transit';
import { parseSourcePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { mergePools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/identity';
import type { SourcePool, PoolSourceRequest } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { CandidateChain } from './chains';
import { uniswapSource } from './uniswap';
import { metricSources } from './metric';
import { parseDexPaprika } from './dexpaprika';
import type { FailureDetails } from './diagnostics';
import type {CandidateComputer} from './compute';
// v2 has no source concurrency queue, including the HTTP connection pool.
// Legacy proxy callers keep their existing transport defaults.
const sourceAgent = new Agent({ keepAlive: true, maxSockets: Infinity, maxTotalSockets: Infinity, maxFreeSockets: 4 });
export const closeSourceConnections = () => sourceAgent.destroy();
export interface SourceRoute { tokens: Address[]; factories: Address[]; pools: SourcePool[]; directions?: { tokenIn: Address;tokenOut: Address }[] }
export interface SourceResult { pools: SourcePool[];routes: SourceRoute[];complete?: boolean;rateLimit?: { retryAfter?: string };failure?:'SOURCE_COOLDOWN'|'SOURCE_TIMEOUT'|'SOURCE_FAILED' }
export type SourceObservation=Pick<FailureDetails,'headersMs'|'bytes'|'status'>;
export interface SourceContext {
  page(url:string,run:(signal:AbortSignal,observe?:(details:SourceObservation)=>void)=>Promise<any>):Promise<{body:any;at:number}>;
  progress(result:SourceResult):void;
  observe?(details:SourceObservation):void;
}
export interface Source { id: string;quota: string;key: string;timeoutMs: number;backgroundTimeoutMs?:number;paged?:boolean;run(signal:AbortSignal,context?:SourceContext):Promise<SourceResult> }
/** Preserve complete normalized V3 state; a lone TVL/L observation is not sufficient. */
export function pancakeStates(pools:SourcePool[], body:any, fetchedAt:number):SourcePool[] {
  for (const p of pools) {
    if (p.protocol !== 1) continue;
    const row = body.pools.find((r:any) => r.protocol === 'v3' && r.address === p.id);if (!row) continue;
    for (const [metric, value] of [['sqrtPriceX96', row.sqrtRatioX96], ['tick', row.tick], ['lpFee', row.fee], ['protocolFee', 0]] as const)
      p.observations.push({ source: 'pancake', metric, value: String(value), fetchedAt, updatedAt: body.updatedAt });
  } return pools;
}
export function orderedTransitRoutes(body:any, pools:SourcePool[], wrappedNative?:Address):SourceRoute[] {
  const rows = body?.data?.simulate?.data?.data?.routes;if (!Array.isArray(rows)) return [];
  return rows.flatMap((row:any) => {
    if (!Array.isArray(row.path_array) || !Array.isArray(row.pool_array) || !Array.isArray(row.factory_array) ||
      row.path_array.length !== row.pool_array.length + 1 || row.factory_array.length !== row.pool_array.length) return [];
    const tokens = row.path_array.map((a:unknown) => typeof a === 'string' ? a.toLowerCase() : '');
    if (!tokens.every((a:string) => /^0x[\da-f]{40}$/.test(a))) return [];
    const normalize = (t:Address, p:SourcePool) => p.protocol !== 2 && t === '0x0000000000000000000000000000000000000000' && wrappedNative ? wrappedNative.toLowerCase() as Address : t;
    const route = row.pool_array.map((id:unknown, i:number) => pools.find((p) => p.id.toLowerCase() === String(id).toLowerCase() &&
      (!p.manager || p.manager.toLowerCase() === String(row.factory_array[i]).toLowerCase()) &&
      [p.token0?.toLowerCase(), p.token1?.toLowerCase()].includes(normalize(tokens[i], p)) && [p.token0?.toLowerCase(), p.token1?.toLowerCase()].includes(normalize(tokens[i + 1], p))));
    return route.every(Boolean) && row.factory_array.every((a:unknown) => typeof a === 'string' && /^0x[\da-f]{40}$/i.test(a)) ? [{ tokens, factories: row.factory_array.map((a:string) => a.toLowerCase()), pools: route as SourcePool[],
      directions: route.map((p:SourcePool, i:number) => ({ tokenIn: normalize(tokens[i], p), tokenOut: normalize(tokens[i + 1], p) })) }] : [];
  });
}
async function json(url:string, signal:AbortSignal, authorization?:string,observe?:(details:SourceObservation)=>void) {
  const start=performance.now();
  const response = await fetch(url, { signal, redirect: authorization ? 'error' : 'follow',
    headers: { accept: 'application/json', ...(authorization ? { Authorization: authorization } : {}) } });
  observe?.({headersMs:Math.round(performance.now()-start),status:response.status});
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(Error(`UPSTREAM_HTTP_${response.status}`), { status: response.status, retryAfter: response.headers.get('retry-after') });
  }
  const reader = response.body!.getReader();let size = 0, text = '';const decoder = new TextDecoder();
  for (;;) { const { value, done } = await reader.read();if (done) break;size += value.length;if (size > 8 * 1024 * 1024) { await reader.cancel();throw Error('UPSTREAM_TOO_LARGE'); }text += decoder.decode(value, { stream: true }); }
  observe?.({bytes:size});
  return JSON.parse(text + decoder.decode());
}
/** HTTP 200 is not proof that GoPlus returned a usable token payload. */
function validateGoPlus(body:any,token:string){
  const providerCode=Number(body?.code),record=body?.result&&Object.entries(body.result).find(([a])=>a.toLowerCase()===token)?.[1] as {dex?:unknown}|undefined;
  let sourceReason:string|undefined;
  if(providerCode===4029)sourceReason='RATE_LIMITED';
  else if(providerCode===2)sourceReason='DATA_PENDING_SYNC';
  else if([2020,2021,4023].includes(providerCode)||providerCode===1&&!Array.isArray(record?.dex))sourceReason='TOKEN_DATA_UNAVAILABLE';
  else if(providerCode!==1)sourceReason=Number.isSafeInteger(providerCode)?'UPSTREAM_API_ERROR':'INVALID_RESPONSE';
  if(sourceReason)throw Object.assign(Error(`GOPLUS_${sourceReason}`),{status:200,sourceReason,...(Number.isSafeInteger(providerCode)?{providerCode}:{})});
}
export function candidateSources(input:CandidateStreamRequest, chain:CandidateChain,computer?:CandidateComputer):Source[] {
  const { source: p } = chain;
  const tokenIn = input.first.enabled ? input.first.tokenOut : input.tokenIn, tokenOut = input.last.enabled ? input.last.tokenIn : input.tokenOut;
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) return [];
  const r:PoolSourceRequest = { chainId: input.chainId, tokenIn, tokenOut, tokenDecimals: input.tokenDecimals }, sources:Source[] = [];
  const uniswap = uniswapSource(input, chain, process.env.CANDIDATE_UNISWAP_API_KEY,computer);if (uniswap)sources.push(uniswap);
  sources.push(...metricSources(input,chain));
  const add = (id:string, quota:string, key:string, timeoutMs:number, run:Source['run']) => sources.push({ id, quota, key, timeoutMs, run });
  const sample = transitSample(r, p);
  if (sample) {
    // EO endpoints are discovered with the configured input sample, never mislabeled as an EI amount.
    if (!input.exactOutput && !input.first.enabled)sample.amountIn = input.amount;
    for (const tokenPocket of [false, true]) {
 if (tokenPocket ? !p.quote3 : !p.transit) continue;
      const id = tokenPocket ? 'tokenpocket' : 'transit';
      add(id, id, JSON.stringify([input.chainId, sample]), 5000, async (signal) => {
        const request = { chainId: input.chainId, ...sample }, raw = await readTransit(request, signal, { tokenPocket, timeoutMs: 5000, connectionAgent: sourceAgent });
        const pools = parseTransitPools(JSON.stringify(extractPools(raw.body, request)), sample, p);
        const routes = orderedTransitRoutes(raw.body, pools, chain.profile.wrappedNative);
        return { pools: tokenPocket ? [] : pools, routes };
      });
    }
  }
  if (p.pancake){add('pancake', 'pancake', JSON.stringify([input.chainId,tokenIn.toLowerCase(),tokenOut.toLowerCase(),'v2,v3,infinityCl,infinityBin','full']), 5000, async (signal,context) => {
    const request = { chainId: input.chainId, addressA: tokenIn, addressB: tokenOut };
    const raw = await readPancake(request, signal, { connectionAgent: sourceAgent,timeoutMs:15000,
      onHeaders:(headersMs:number,status:number)=>context?.observe?.({headersMs,status}) }), body = extractPancakePools(raw.body, request);
    context?.observe?.({bytes:raw.bytes});
    const at = Date.now();return { pools: pancakeStates(parsePancakePools(JSON.stringify(body), r, p, at), body, at), routes: [] };
  });sources.at(-1)!.backgroundTimeoutMs=15000;}
  for (const id of ['dexscreener', 'geckoterminal', 'goplus', 'rhpools', 'dexpaprika'] as const) {
    const network = p.networks[id];if (!network) continue;
    const authorization = id === 'dexpaprika' ? process.env.CANDIDATE_DEXPAPRIKA_API_KEY : undefined;
    if (id === 'dexpaprika' && !authorization) continue;
    const tokens = [...new Set([tokenIn, tokenOut].map((t) => t.toLowerCase() as Address))].filter((t) => !p.common.some((c) => c.toLowerCase() === t));
    if (!tokens.length) continue;
    for(const token of tokens){
    add(id, id, JSON.stringify([input.chainId,network,token,{page:1,offset:0,limit:100}]), id === 'rhpools' ? 5000 : 4000, async (signal,context) => {
      const found:SourcePool[] = [];
      try {
        let offset:number | undefined = 0, page = 1, cursor:string | undefined;
        const cursors = new Set<string>();
        do {
        const url:string = id === 'dexscreener' ? `https://api.dexscreener.com/token-pairs/v1/${network}/${token}` :
          id === 'geckoterminal' ? `https://api.geckoterminal.com/api/v2/networks/${network}/tokens/${token}/pools?page=${page}` :
          id === 'goplus' ? `https://api.gopluslabs.io/api/v1/token_security/${network}?contract_addresses=${token}` :
          id === 'dexpaprika' ? `https://api.dexpaprika.com/networks/${network}/pools/search?${new URLSearchParams({token_address:token,order_by:'liquidity_usd',sort:'desc',limit:'100',...(cursor?{cursor}:{})})}` :
          `https://rhpools.lol/api/v1/pools?token=${token}&offset=${offset}&limit=100`;
        const load=async(s:AbortSignal,observe?:(details:SourceObservation)=>void)=>{
          const body=await json(url,s,authorization,observe);
          if(id==='goplus')validateGoPlus(body,token);
          return body;
        };
        const loaded:{body:any;at:number}=context?await context.page(url,load):{body:await load(signal),at:Date.now()};
        const body=loaded.body,pools=id==='dexpaprika'?parseDexPaprika(body,token,network,loaded.at):parseSourcePools(id,body,token,p,loaded.at);
        found.push(...pools);
        if(pools.length)context?.progress({pools,routes:[],complete:false});
        if (id === 'dexpaprika' && body.has_next_page) {
          const next = body.next_cursor;
          if (typeof next !== 'string' || !next || cursors.has(next)) throw Error('INVALID_PAGINATION');
          cursors.add(next);cursor=next;
          if (++page > 100) throw Error('PAGINATION_LIMIT');
        } else if (id === 'rhpools') { const next = body.next_offset;if (next === null)offset = undefined;else if (Number.isSafeInteger(next) && next > offset!)offset = next;else throw Error('INVALID_PAGINATION'); } else if (id === 'geckoterminal' && body.links?.next) { page++;if (page > 100) throw Error('PAGINATION_LIMIT'); } else offset = undefined;
        } while (offset !== undefined);
} catch (error) {
        if (!found.length) throw error;
        const limited = error as { status?: number;retryAfter?: string | null };
        const message=error instanceof Error?error.message:'';
        return { pools: mergePools([found]), routes: [], complete: false,
          failure:message==='SOURCE_COOLDOWN'?'SOURCE_COOLDOWN':/TIMEOUT|abort/i.test(message)?'SOURCE_TIMEOUT':'SOURCE_FAILED',
          ...(limited.status === 429 ? { rateLimit: { retryAfter: limited.retryAfter ?? undefined } } : {}) };
      }
      return { pools: mergePools([found]), routes: [], complete: true };
    });
    sources.at(-1)!.paged=true;
    }
  } return sources;
}
