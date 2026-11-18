import type { Address, Hex } from 'viem';

export interface Task { taskId: string; revision: number; chainId: 56; tokenIn: Address; tokenOut: Address; probeAmountIn: string; triggerAmountOut: string; expiresAt: number; scanIntervalMs: number }
export interface Segment { segment: { adapter: Address; params: { tokens: Address[]; hopData: Hex[]; recipient: Address; context: Hex } }; fundingAmount: string; amountInMax: string; amountOut: string }
export interface Plan { feeNode: string; segments: Segment[] }
export interface Quote { plan: Plan; amountIn: string; amountOut: string; feeToken: Address; feeAmount: string }
export interface Config { chainId: 56; contract: Address; swapExecutor: Address; fixedRouteQuoter: Address; quoteUrl: string; quoteConfigUrl: string; browserRpcUrls: string[]; allowedAdapters: Address[] }
const address = (v: unknown): v is Address => typeof v === 'string' && /^0x[0-9a-f]{40}$/i.test(v);
const hex = (v: unknown): v is Hex => typeof v === 'string' && /^0x(?:[0-9a-f]{2})*$/i.test(v) && v.length <= 16386;
export function uint(v: unknown): bigint { if (typeof v !== 'string' || !/^(0|[1-9][0-9]{0,77})$/.test(v) || BigInt(v) >= 1n << 256n) throw Error('INVALID_UINT'); return BigInt(v); }
export function tasks(value: unknown): Task[] {
  const rows = (value as { tasks?: unknown })?.tasks;
  if (!Array.isArray(rows) || rows.length > 2) throw Error('INVALID_TASK_BATCH');
  for (const t of rows) {
    if (!t || !/^[a-f0-9]{32}$/.test(t.taskId) || !Number.isSafeInteger(t.revision) || t.revision < 0 || t.chainId !== 56 || !address(t.tokenIn) || !address(t.tokenOut) || !Number.isSafeInteger(t.expiresAt) || t.expiresAt > Date.now() + 35000 || t.scanIntervalMs < 5000 || t.scanIntervalMs > 10000) throw Error('INVALID_TASK');
    if (uint(t.probeAmountIn) === 0n || uint(t.triggerAmountOut) === 0n) throw Error('INVALID_PROBE');
  }
  return rows;
}
export function validateQuote(q: Quote, t: Task, c: Config): Quote {
  uint(q.amountIn); uint(q.amountOut); uint(q.feeAmount);
  if (!address(q.feeToken) || !q.plan || !Array.isArray(q.plan.segments) || !q.plan.segments.length || q.plan.segments.length > 16) throw Error('INVALID_QUOTE');
  uint(q.plan.feeNode); let previous = t.tokenIn.toLowerCase(), hops = 0;
  const adapters = new Set(c.allowedAdapters.map((a) => a.toLowerCase())); const assets = new Set<string>(['0x' + '0'.repeat(40)]);
  for (const step of q.plan.segments) {
    uint(step.fundingAmount); uint(step.amountInMax); uint(step.amountOut);
    const p = step.segment?.params;
    if (!address(step.segment?.adapter) || !p || !Array.isArray(p.tokens) || p.tokens.length < 2 || !p.tokens.every(address) || !Array.isArray(p.hopData) || !p.hopData.every(hex) || !address(p.recipient) || !hex(p.context)) throw Error('INVALID_SEGMENT');
    const adapter = step.segment.adapter.toLowerCase(); const zero = '0x' + '0'.repeat(40), wbnb = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
    if (adapter === zero) { if (p.tokens.length !== 2 || p.hopData.length > 1 || new Set(p.tokens.map((a) => a.toLowerCase())).size !== 2 || !p.tokens.every((a) => [zero, wbnb].includes(a.toLowerCase()))) throw Error('INVALID_WRAP'); } else if (!adapters.has(adapter) || p.hopData.length !== p.tokens.length - 1) throw Error('ADAPTER_NOT_ALLOWED');
    if (p.tokens[0].toLowerCase() !== previous || ![c.contract.toLowerCase(), c.swapExecutor.toLowerCase()].includes(p.recipient.toLowerCase())) throw Error('ROUTE_CONTEXT');
    p.tokens.forEach((a) => assets.add(a.toLowerCase())); hops += p.tokens.length - 1; previous = p.tokens[p.tokens.length - 1]!.toLowerCase();
  }
  if (previous !== t.tokenOut.toLowerCase() || hops > 32 || assets.size > 32) throw Error('ROUTE_LIMIT'); return q;
}
export async function streamQuote(response: Response, requestId: string, signal: AbortSignal): Promise<Quote> {
  if (!response.ok || !response.body) throw Error('QUOTE_HTTP');
  const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '', size = 0, sequence = 0, ended = false, best: Quote | undefined;
  const cancel = () => { void reader.cancel(); }; signal.addEventListener('abort', cancel, { once: true });
  try {
    for (;;) {
      const chunk = await reader.read(); signal.throwIfAborted(); size += chunk.value?.byteLength ?? 0; if (size > 16 * 1024 * 1024) throw Error('STREAM_LIMIT');
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      let split: number;
      while ((split = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, split); buffer = buffer.slice(split + 1); if (!line.trim()) continue; const e = JSON.parse(line);
        if (ended || e.version !== 1 || e.requestId !== requestId || e.sequence !== ++sequence) throw Error('STREAM_SEQUENCE');
        if (e.type === 'quote') { if (!Number.isSafeInteger(e.quotedAt) || !Number.isSafeInteger(e.expiresAt) || e.quotedAt <= 0 || e.expiresAt <= e.quotedAt || e.expiresAt > e.quotedAt + 5000) throw Error('QUOTE_LIFETIME'); if (!best || uint(e.quote.amountOut) > uint(best.amountOut)) best = e.quote; } else if (e.type === 'end') { if (![e.complete, e.sourcesComplete, e.evaluationComplete, e.hasQuote].every((v) => typeof v === 'boolean') || e.complete !== (e.sourcesComplete && e.evaluationComplete) || e.hasQuote !== !!best) throw Error('STREAM_COMPLETION'); ended = true; } else if (e.type !== 'history') throw Error('QUOTE_ERROR');
      }
      if (chunk.done) { if (!ended || buffer.trim() || !best) throw Error('STREAM_TRUNCATED'); return best; }
    }
  } finally { signal.removeEventListener('abort', cancel); await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
