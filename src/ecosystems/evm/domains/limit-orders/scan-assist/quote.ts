import { LIMIT_CONTRACT } from '../contract';
import { call, readContract } from 'viem/actions';
import { createClient, http, encodeFunctionData, decodeFunctionResult, erc20Abi } from 'viem';
import type { Abi, Address } from 'viem';
import quoterAbi from '../abi/FixedRouteQuoter.json';
import fixture from '../examples/quote-request-template.json';
import { streamQuote, validateQuote } from './protocol';
import type { Task, Config, Quote, Plan } from './protocol';

export function createQuoter(config: Config) {
  if (config.chainId !== 56 || config.contract.toLowerCase() !== LIMIT_CONTRACT
    || config.quoteUrl !== 'https://api.muskswap.ai/v3/quote' || config.quoteConfigUrl !== 'https://api.muskswap.ai/quote/config') {
    throw Error('INVALID_SCAN_CONFIG');
  }
  const publicUrls = config.browserRpcUrls.filter((url) => {
    const endpoint = new URL(url);
    return endpoint.protocol === 'https:' && !endpoint.username && !endpoint.password
      && endpoint.origin === 'https://bsc-dataseed.bnbchain.org' && endpoint.pathname === '/' && !endpoint.search && !endpoint.hash;
  });
  if (!publicUrls.length) throw Error('NO_PUBLIC_BROWSER_RPC');
  const url = publicUrls[Math.floor(Math.random() * publicUrls.length)];
  const client = createClient({ transport: http(url, { timeout: 2500, retryCount: 0, batch: false, fetchOptions: { credentials: 'omit', redirect: 'error' } }) });
  const decimals = new Map<string, number>(), routes = new Map<string, { plan: Plan; time: number }>(); let adapterConfig: unknown, blockedUntil = 0, generation = 0;
  async function loadConfig(signal: AbortSignal) {
    if (adapterConfig) return;
    const r = await fetch(config.quoteConfigUrl, { signal, credentials: 'omit', redirect: 'error' }); if (!r.ok) throw Error('CONFIG_HTTP');
    const value = await r.json(); if (value?.version !== 1 || value.chains?.['56']?.executor?.toLowerCase() !== config.swapExecutor.toLowerCase()) throw Error('CONFIG_INVALID');
    const published = new Set(Object.values(value.chains['56'].adapters ?? {}).map((a) => String(a).toLowerCase()));
    if (!config.allowedAdapters.every((a) => published.has(a.toLowerCase()))) throw Error('ADAPTER_CONFIG_CHANGED'); adapterConfig = value;
  }
  return async (task: Task, signal: AbortSignal): Promise<Quote> => {
    if (Date.now() < blockedUntil) throw Error('QUOTE_BACKOFF'); await loadConfig(signal); const revision = generation;
    const key = `${task.tokenIn}:${task.tokenOut}:${task.probeAmountIn}`, cached = routes.get(key);
    let plan = cached && Date.now() - cached.time < 600000 ? cached.plan : undefined;
    if (!plan) {
      for (const token of [task.tokenIn, task.tokenOut]) if (!decimals.has(token)) { signal.throwIfAborted(); decimals.set(token, await readContract(client, { address: token, abi: erc20Abi, functionName: 'decimals' })); if (decimals.size > 96)decimals.delete(decimals.keys().next().value!); }
      const requestId = crypto.randomUUID(), request = structuredClone(fixture.quoteRequest);
      Object.assign(request, { requestId, chainId: 56, account: config.contract, tokenIn: task.tokenIn, tokenOut: task.tokenOut, amount: task.probeAmountIn, tokenDecimals: { [task.tokenIn]: decimals.get(task.tokenIn), [task.tokenOut]: decimals.get(task.tokenOut) } }); request.context.recipient = config.contract;
      const response = await fetch(config.quoteUrl, { method: 'POST', credentials: 'omit', redirect: 'error', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' }, body: JSON.stringify(request), signal });
      if (response.status === 429 || response.status === 503) { const h = response.headers.get('Retry-After') ?? ''; const ms = /^\d+$/.test(h) ? Number(h) * 1000 : Date.parse(h) - Date.now(); blockedUntil = Date.now() + Math.min(3600000, Math.max(15000, Number.isFinite(ms) ? ms : 15000)); await response.body?.cancel(); throw Error('QUOTE_BACKOFF'); }
      if (response.status === 400) { const e = await response.json(); if (e.error === 'QUOTE_ADAPTER_CONFIG_CHANGED') { generation++; adapterConfig = undefined; routes.clear(); } throw Error('QUOTE_REBUILD_REQUIRED'); }
      const q = validateQuote(await streamQuote(response, requestId, signal), task, config); plan = q.plan; routes.set(key, { plan, time: Date.now() }); if (routes.size > 48) routes.delete(routes.keys().next().value!);
    }
    signal.throwIfAborted(); const start = performance.now();
    const data = encodeFunctionData({ abi: quoterAbi as Abi, functionName: 'requoteFixedExactInput', args: [plan, BigInt(task.probeAmountIn), { recipient: config.contract, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 }] });
    const result = await call(client, { to: config.fixedRouteQuoter, account: config.contract as Address, data }); signal.throwIfAborted();
    if (!result.data || performance.now() - start >= 5000 || revision !== generation) throw Error('QUOTE_STALE');
    // Convert integer values only; addresses and opaque adapter bytes remain unchanged.
    const q = JSON.parse(JSON.stringify(decodeFunctionResult({ abi: quoterAbi as Abi, functionName: 'requoteFixedExactInput', data: result.data }), (_, v) => typeof v === 'bigint' ? v.toString() : v)) as Quote;
    if (q.amountIn !== task.probeAmountIn) throw Error('INPUT_MISMATCH'); return validateQuote(q, task, config);
  };
}
