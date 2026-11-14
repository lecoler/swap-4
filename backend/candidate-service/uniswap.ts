import type { Address, Hex } from 'viem';
import { computeV4PoolId, orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { SourcePool, DepthObservation } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import type { CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { PoolIdentity } from './pool-identity';
import type { CandidateChain } from './chains';
import type { Source, SourceResult, SourceRoute } from './sources';
import type {CandidateComputer} from './compute';
import {prepareTask} from './preparation';

const ZERO = '0x0000000000000000000000000000000000000000';
const address = (v:unknown):v is Address => typeof v === 'string' && /^0x[\da-f]{40}$/i.test(v);
const integer = (v:unknown, min:number, max:number) => (typeof v === 'number' || typeof v === 'string' && /^-?\d+$/.test(v)) && Number.isSafeInteger(Number(v)) && Number(v) >= min && Number(v) <= max;
const uint = (v:unknown) => typeof v === 'string' && /^\d{1,78}$/.test(v);
const record = (v:unknown):Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
export const UNISWAP_QUOTE_URL = 'https://entry-gateway.backend-prod.api.uniswap.org/quote';

/** Only pool identities and ordered branches survive this boundary; no calldata or permits. */
export function parseUniswap(body:unknown, chain:CandidateChain, fetchedAt:number,check:()=>void=()=>{}):SourceResult {
  const response = record(body), route = record(response.quote).route;
  if (response.routing !== 'CLASSIC' || !Array.isArray(route)) return { pools: [], routes: [] };
  const state = new PoolIdentity(chain);
  const pools = new Map<string, SourcePool>(), routes:SourceRoute[] = [];
  const token = (value:unknown) => { const t = record(value);return address(t.address) && Number(t.chainId) === chain.profile.chainId ? t.address.toLowerCase() as Address : undefined; };
  for (const branch of route) {
    check();
    if (!Array.isArray(branch) || !branch.length) continue;
    const hints:SourcePool[] = [], factories:Address[] = [], directions:{ tokenIn: Address;tokenOut: Address }[] = [];
    let valid = true;
    for (const raw of branch) {
      check();
      const row = record(raw);
      const protocol = row?.type === 'v2-pool' ? 0 : row?.type === 'v3-pool' ? 1 : row?.type === 'v4-pool' ? 2 : undefined;
      let a = token(row?.tokenIn), b = token(row?.tokenOut);
      if (protocol === undefined || !a || !b) { valid = false;continue; }
      if (protocol < 2) { if (a === ZERO)a = chain.profile.wrappedNative.toLowerCase() as Address;if (b === ZERO)b = chain.profile.wrappedNative.toLowerCase() as Address; }
      if (a === b) { valid = false;continue; }
      const [token0, token1] = orderedTokens(a, b), id = row.address ?? row.poolId;
      if (typeof id !== 'string' || !(protocol === 2 ? /^0x[\da-f]{64}$/i : /^0x[\da-f]{40}$/i).test(id)) { valid = false;continue; }
      const h:SourcePool = { id: id.toLowerCase() as Hex, protocol, token0, token1, queriedTokens: [a, b], sources: ['uniswap'], observations: [] };
      if (protocol !== 0) { if (!integer(row.fee, 0, protocol === 2 ? 0x800000 : 999999)) { valid = false;continue; }h.fee = Number(row.fee); }
      if (protocol === 2) {
        if (!address(row.hooks) || !integer(row.tickSpacing, 1, 32767) || (h.fee! > 1000000 && h.fee !== 0x800000)) { valid = false;continue; }
        const manager = chain.profile.sources.v4Sources[0]?.manager;
        if (!manager || row.poolManager && String(row.poolManager).toLowerCase() !== manager.toLowerCase()) { valid = false;continue; }
        h.manager = manager;h.key = { currency0: token0, currency1: token1, fee: h.fee!, tickSpacing: Number(row.tickSpacing), hooks: row.hooks.toLowerCase() as Address };
        if (computeV4PoolId(h.key) !== h.id) { valid = false;continue; }
      }
      const identity = state.identify([h])[0];if (!identity) { valid = false;continue; }
      const observe = (metric:DepthObservation['metric'], value:unknown) => h.observations.push({ source: 'uniswap', metric, value: String(value), fetchedAt });
      const reserve0 = record(row.reserve0), reserve1 = record(row.reserve1);
      if (protocol === 0 && token(reserve0.token) === token0 && token(reserve1.token) === token1 && uint(reserve0.quotient) && uint(reserve1.quotient)) {
        observe('reserve0', reserve0.quotient);observe('reserve1', reserve1.quotient);
      } else if (protocol === 1 && uint(row.liquidity) && uint(row.sqrtRatioX96) && integer(row.tickCurrent, -887272, 887272)) {
        observe('liquidity', row.liquidity);observe('sqrtPriceX96', row.sqrtRatioX96);observe('tick', row.tickCurrent);observe('lpFee', h.fee);observe('protocolFee', 0);
      }
      pools.set(`${h.manager ?? ''}:${h.id}`, h);hints.push(h);factories.push(identity.source);directions.push({ tokenIn: a, tokenOut: b });
    }
    const nativePair = (a:Address, b:Address) => a !== b && [a, b].every((t) => t === ZERO || t === chain.profile.wrappedNative.toLowerCase());
    if (valid && directions.every((d, i) => !i || directions[i - 1].tokenOut === d.tokenIn || nativePair(directions[i - 1].tokenOut, d.tokenIn)))
      routes.push({ pools: hints, factories, directions, tokens: [directions[0].tokenIn, ...directions.map((d) => d.tokenOut)] });
  }
  return { pools: [...pools.values()], routes };
}

export function uniswapSource(input:CandidateStreamRequest, chain:CandidateChain, key:string | undefined,computer?:CandidateComputer):Source | undefined {
  if (!key) return;
  // A fixed boundary changes the amount of the ordinary segment on this side.
  // Do not mislabel an endpoint amount or invent an EO target for that segment.
  if (input.exactOutput ? input.last.enabled : input.first.enabled) return;
  const tokenIn = input.first.enabled ? input.first.tokenOut : input.tokenIn, tokenOut = input.last.enabled ? input.last.tokenIn : input.tokenOut;
  if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) return;
  const request = { amount: input.amount, generatePermitAsTransaction: false, swapper: input.account ?? input.context.recipient,
    tokenIn, tokenInChainId: input.chainId, tokenOut, tokenOutChainId: input.chainId, type: input.exactOutput ? 'EXACT_OUTPUT' : 'EXACT_INPUT',
    urgency: 'urgent', protocols: ['V2', 'V3', 'V4'], hooksOptions: 'V4_HOOKS_INCLUSIVE', autoSlippage: 'DEFAULT' };
  return { id: 'uniswap', quota: 'uniswap', key: JSON.stringify(request), timeoutMs: 5000, run: async (signal) => {
    const response = await fetch(UNISWAP_QUOTE_URL, { method: 'POST', signal, redirect: 'error', headers: { 'content-type': 'application/json', accept: 'application/json', 'x-api-key': key }, body: JSON.stringify(request) });
    if (!response.ok && response.status !== 404) { await response.body?.cancel();throw Object.assign(Error(`UPSTREAM_HTTP_${response.status}`), { status: response.status, retryAfter: response.headers.get('retry-after') }); }
    const reader = response.body!.getReader(), decoder = new TextDecoder();let text = '', size = 0;
    for (;;) { const { value, done } = await reader.read();if (done) break;size += value.length;if (size > 8 * 1024 * 1024) { await reader.cancel();throw Error('UPSTREAM_TOO_LARGE'); }text += decoder.decode(value, { stream: true }); }
    const body = JSON.parse(text + decoder.decode());
    // Gateway uses 404 for both no-route and upstream timeouts. Only the former
    // is a completed empty result; an outage follows the shared cooldown path.
    if (response.status === 404) {
      if (['NoRouteFoundError', 'ResourceNotFound'].includes(body.errorCode)) return { pools: [], routes: [] };
      throw Error('UNISWAP_UPSTREAM_UNAVAILABLE');
    }
    return prepareTask(computer,{kind:'uniswap',input:{chainId:input.chainId,metric:!!chain.deployment.metric},body,at:Date.now()},signal);
  } };
}
