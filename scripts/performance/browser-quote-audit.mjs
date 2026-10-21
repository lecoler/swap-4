/* global window, document, location, requestAnimationFrame, cancelAnimationFrame */
import { AggregatorClient } from '../../src/ecosystems/evm/domains/swap-aggregator/client.ts';
import { AggregatorQuoteSource } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-source.ts';
import { parseCandidates } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types.ts';
import { candidateWireDecoder } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire.ts';
import { encodeFunctionData } from 'viem';
import { QuoteAudit, normalizedAmount, formatAtomicAmount } from './quote-audit.mjs';

// Installed explicitly in local index.html. Never imported by the application.
if (import.meta.env.DEV) {
  const slot = Symbol.for('musk-quote-audit');
  window[slot]?.();
  const audit = new QuoteAudit(), clients = new WeakMap(), stages = new WeakMap(), pending = new Map();
  let scope, timer, frame, disposed = false, reported = 0, previousContext, captureCandidates = false;
  const originals = { quote: AggregatorQuoteSource.prototype.quote, search: AggregatorClient.prototype.search,
    requote: AggregatorClient.prototype.requote, quoteHistory: AggregatorClient.prototype.quoteHistory,
    call: AggregatorClient.prototype.call, fetch: window.fetch };
  const input = (id) => document.getElementById(id);
  const pay = () => input('swap-pay-amount');
  const receive = () => input('swap-receive-amount');
  const errorState = (error) => error?.name === 'AbortError' ? 'aborted' : 'failed';
  const quoteFields = (quote, context) => ({ input: quote.inputAmount, output: quote.outputAmount,
    outputDecimals: context.outputToken.decimals, routeHash: quote.raw?.routeHash,
    evaluationComplete: quote.raw?.evaluationComplete });
  const contextFields = (context) => ({ chainId: context.chainId, tokenIn: context.inputToken.address,
    tokenOut: context.outputToken.address, mode: context.quoteSide === 'exactOut' ? 'EO' : 'EI',
    amount: context.quoteSide === 'exactOut' ? context.receiveAmount : context.payAmount });

  const panel = document.createElement('aside');panel.id = 'quote-audit-panel';
  panel.style.cssText = 'position:fixed;bottom:4px;left:4px;z-index:2147483647;background:#fff;color:#111;border:1px solid #888;padding:8px;max-width:420px;font:12px monospace';
  const status = document.createElement('span'), report = document.createElement('pre');
  report.id = 'quote-audit-report';report.style.cssText = 'max-height:160px;overflow:auto;white-space:pre-wrap';
  const requests = [], quoteEntries = [], sources = new WeakMap();let sourceCount = 0;
  const snapshot = () => JSON.stringify({ version: 2, generatedAt: new Date().toISOString(),
    requests, quoteEntries, runs: audit.report() }, null, 2);
  const refresh = () => { report.textContent = snapshot(); };
  const button = (label, action) => {
 const el = document.createElement('button');el.type = 'button';
    el.textContent = label;el.addEventListener('click', action);panel.append(el);
};
  panel.append(status);
  button('更新测量报告', refresh);
  button('导出测量 JSON', () => {
    const url = URL.createObjectURL(new Blob([snapshot()], { type: 'application/json' }));
    const link = document.createElement('a');link.href = url;link.download = `musk-quote-audit-${Date.now()}.json`;
    link.click();setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  button('停止计量', () => { audit.stop('paused');refresh(); });
  const diagnosticLabel = document.createElement('label'), diagnostic = document.createElement('input');diagnostic.type = 'checkbox';
  diagnostic.addEventListener('change', () => { captureCandidates = diagnostic.checked; });
  diagnosticLabel.append(diagnostic, '记录候选诊断');panel.append(diagnosticLabel);
  panel.append(report);document.body.append(panel);

  const onInput = (event) => {
    const el = event.target;
    if (!['swap-pay-amount', 'swap-receive-amount'].includes(el?.id)) return;
    clearTimeout(timer);
    if (!normalizedAmount(el.value) || normalizedAmount(el.value) === '0') { audit.stop('cleared');refresh();return; }
    const url = new URL(location.href), tokenIn = url.searchParams.get('i'), tokenOut = url.searchParams.get('o');
    if (!tokenIn || !tokenOut) { status.textContent = '请先完成选币，确认 URL 币对后再输入金额。';return; }
    const mode = el.id === 'swap-receive-amount' ? 'EO' : 'EI';
    audit.start({ tokenIn, tokenOut, mode, amount: el.value,
      initialDisplay: (mode === 'EO' ? pay() : receive())?.value });
    // Only ends the measurement window. It does not cancel, retry or issue application requests.
    timer = setTimeout(() => { audit.stop('timeout');refresh(); }, 30000);
  };
  document.addEventListener('input', onInput, true);

  const poll = () => {
    if (disposed) return;
    const run = audit.active;
    if (run && !run.finished) { audit.display((run.mode === 'EO' ? pay() : receive())?.value ?? '');audit.seal(); }
    if (run?.finished && reported !== run.id) {
      reported = run.id;refresh();console.info('[musk-quote-audit] ' + JSON.stringify(audit.report().at(-1)));
    }
    status.textContent = run ? `#${run.id} ${run.mode} ${run.status ?? '计量中'} ` : '计量就绪（不主动请求） ';
    frame = requestAnimationFrame(poll);
  };
  frame = requestAnimationFrame(poll);

  const wrappedQuote = async function(context, options) {
    if (!sources.has(this)) sources.set(this, ++sourceCount);
    const entry = { ...contextFields(context), at: Math.round(performance.now()), firstOnly: !!options.firstOnly,
      source: sources.get(this), requestKey: options.requestKey, slippageBps: context.slippageBps };
    quoteEntries.push(entry);if (quoteEntries.length > 40)quoteEntries.shift();
    options.signal?.addEventListener('abort', () => { entry.abortedAt = Math.round(performance.now()); }, { once: true });
    // The collector binds chain only after pair, amount and quote side match.
    const attempt = audit.attempt(contextFields(context), !!options.firstOnly);
    if (!attempt) {
      try { return await originals.quote.call(this, context, options); }
      catch (error) { entry.error = errorState(error);throw error; }
      finally { entry.endedAt = Math.round(performance.now()); }
    }
    const compared = { slippageBps: context.slippageBps, exactOutTaxBps: context.exactOutTaxBps,
      feeMode: context.feeMode, feeConfigVersion: context.feeConfigVersion,
      inputRouting: JSON.stringify(context.inputToken.v2Routing), outputRouting: JSON.stringify(context.outputToken.v2Routing),
      inputDecimals: context.inputToken.decimals, outputDecimals: context.outputToken.decimals };
    attempt.contextChanges = previousContext?.run === attempt.run
      ? Object.keys(compared).filter((key) => compared[key] !== previousContext.values[key]) : [];
    attempt.slippageBps = context.slippageBps;attempt.exactOutTaxBps = context.exactOutTaxBps;
    previousContext = { run: attempt.run, values: compared };
    const enter = () => { scope = attempt;queueMicrotask(() => { if (scope === attempt) scope = undefined; }); };
    try {
      const result = await originals.quote.call(this, context, { ...options,
        beforeSearch: () => { enter();options.beforeSearch?.(); },
        onProgress: (value) => { audit.progress(attempt, quoteFields(value, context));options.onProgress?.(value); } });
      audit.endAttempt(attempt, 'ok', quoteFields(result, context));return result;
    } catch (error) { entry.error = errorState(error);audit.endAttempt(attempt, errorState(error));throw error; }
    finally { entry.endedAt = Math.round(performance.now()); }
  };
  AggregatorQuoteSource.prototype.quote = wrappedQuote;
  const bind = (client) => {
    if (scope && audit.live(scope.run)) clients.set(client, scope);
    const attempt = clients.get(client);return attempt && audit.live(attempt.run) ? attempt : undefined;
  };
  const wrappedSearch = async function(selection, ...args) {
    const attempt = bind(this), stage = attempt && audit.stage(attempt, selection.kind ?? 'candidates', selection.groups?.length ?? 0);
    if (stage) stages.set(this, stage);
    if (stage && captureCandidates && selection.kind === 'layered') stage.replay = JSON.parse(JSON.stringify({
      sample: selection.tokenOut, eo: args[1], amount: args[0], prepared: { ...selection,
        context: { ...args[2].context, recipient: '0x1111111111111111111111111111111111111111' } },
    }, (_key, value) => typeof value === 'bigint' ? value.toString() : value));
    try {
 const result = await originals.search.call(this, selection, ...args);
      if (stage) audit.endStage(attempt.run, stage, result.evaluationComplete ? 'complete' : 'incomplete');return result;
    } catch (error) { if (stage) audit.endStage(attempt.run, stage, errorState(error));throw error; } finally { if (stages.get(this) === stage) stages.delete(this); }
  };
  const wrappedRequote = function(...args) { bind(this);return originals.requote.apply(this, args); };
  const wrappedHistory = function(...args) { bind(this);return originals.quoteHistory.apply(this, args); };
  AggregatorClient.prototype.search = wrappedSearch;AggregatorClient.prototype.requote = wrappedRequote;
  AggregatorClient.prototype.quoteHistory = wrappedHistory;
  const wrappedCall = async function(address, abi, method, args, ...rest) {
    const attempt = clients.get(this), contracts = this.deployment.contracts;
    const kind = ['LayeredPathQuoter', 'PathQuoter', 'FixedRouteQuoter'].find((name) => contracts[name]?.toLowerCase() === address.toLowerCase());
    if (!attempt || !audit.live(attempt.run) || !kind) return originals.call.call(this, address, abi, method, args, ...rest);
    const label = { LayeredPathQuoter: 'layered', PathQuoter: 'path', FixedRouteQuoter: 'fixed' }[kind];
    const call = audit.call(attempt, stages.get(this), label, method, label === 'layered' ? {
      groups: args[0].groups.length, legs: args[0].legs.length, continuation: args[6] !== '0x' } : {});
    if (label === 'fixed') call.caller = new Error().stack?.split('\n').filter((line) => line.includes('/quote-source.ts'))
      .map((line) => line.match(/quote-source\.ts[^:]*:(\d+:\d+)/)?.[1]).filter(Boolean);
    // Correlation stays in memory only. No URL, calldata, account or headers enter reports.
    const key = `${address}:${encodeFunctionData({ abi, functionName: method, args })}`.toLowerCase();
    const entry = { run: attempt.run, call }, entries = pending.get(key) ?? new Set();entries.add(entry);pending.set(key, entries);
    try {
 const result = await originals.call.call(this, address, abi, method, args, ...rest);
      if (label === 'layered') Object.assign(call, { fullChecks: Number(result.fullChecks), failures: Number(result.failures), cacheHits: Number(result.cacheHits),
        groupResults: result.groups.map((g, i) => ({ currencies: args[0].groups[i].currencies, valid: g.valid,
          error: g.error, pools: g.path.map((index) => ({ protocol: args[0].legs[Number(index)].protocol,
            data: args[0].legs[Number(index)].data })) })) });
      audit.endCall(attempt.run, call, 'ok', label === 'layered' ? { status: result.status,
        evaluationComplete: result.evaluationComplete, nextGroup: Number(result.nextGroup), probes: Number(result.probes) } : {});return result;
    } catch (error) { audit.endCall(attempt.run, call, errorState(error));throw error; } finally { entries.delete(entry);if (!entries.size) pending.delete(key); }
  };
  AggregatorClient.prototype.call = wrappedCall;

  const readers = new Set();
  const observe = async (response, run, stream, captured) => {
    if (!response.ok || !response.body) { if (stream) audit.endStream(run, stream, 'failed');return; }
    const reader = response.clone().body.getReader(), decoder = new TextDecoder(), expand = candidateWireDecoder();readers.add(reader);let buffer = '', ended = false;
    try {
      for (;;) {
        const chunk = await reader.read();if (disposed) break;
        buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
        let split;
        while ((split = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, split);buffer = buffer.slice(split + 1);if (!line.trim()) continue;
          const wire = parseCandidates(line), event = wire.version === 2 ? expand(wire) : wire;
          (captured.events ??= []).push({ type: event.type, at: Math.round(performance.now()),
            ...(event.type === 'end' ? { complete: event.complete, sourcesComplete: event.sourcesComplete, evaluationComplete: event.evaluationComplete } : {}) });
          if (event.type === 'candidates' && stream) audit.candidates(run, stream, event.groups);
          if (event.type === 'end') { ended = true;if (stream) audit.endStream(run, stream, 'ended', event.complete); }
        }
        if (chunk.done) { if (stream && (!ended || buffer.trim())) audit.endStream(run, stream, 'truncated');break; }
      }
    } catch (error) { if (stream) audit.endStream(run, stream, errorState(error)); } finally { readers.delete(reader);void reader.cancel().catch(() => undefined);reader.releaseLock(); }
  };
  const wrappedFetch = async function(resource, init) {
    let body, run, stream, captured;
    // The application's JSON requests use string bodies. Other traffic is not inspected.
    if (typeof init?.body === 'string') { try { body = JSON.parse(init.body); } catch { /* Non-JSON requests are out of scope. */ } }
    if ([1, 2].includes(body?.version) && body.requestId && body.tokenIn && body.tokenOut && body.tokenDecimals) {
      const { requestId, account: _account, context: _context, ...publicInput } = body;
      void _account;
      captured = { ...publicInput, at: Math.round(performance.now()), requestId,
        context: { ..._context, recipient: '(redacted)' } };
      requests.push(captured);if (requests.length > 40)requests.shift();
      init.signal?.addEventListener('abort', () => { captured.abortedAt = Math.round(performance.now()); }, { once: true });
      run = audit.active;
      const token = body.exactOutput ? body.tokenOut : body.tokenIn, decimals = body.tokenDecimals[token.toLowerCase()];
      if (run && Number.isInteger(decimals) && audit.matches(run, { chainId: body.chainId, tokenIn: body.tokenIn,
        tokenOut: body.tokenOut, mode: body.exactOutput ? 'EO' : 'EI', amount: formatAtomicAmount(body.amount, decimals) })) {
        const attempt = [...run.attempts].reverse().find((a) => a.state === 'pending' && !a.firstOnly);
        if (attempt) stream = audit.stream(attempt);
      }
    } else if (body) for (const rpc of Array.isArray(body) ? body : [body]) {
      if (rpc.method !== 'eth_call') continue;
      const entries = pending.get(`${rpc.params?.[0]?.to}:${rpc.params?.[0]?.data}`.toLowerCase());
      if (entries?.size === 1) { const entry = [...entries][0];audit.http(entry.run, entry.call); } else if (entries?.size > 1) for (const affected of new Set([...entries].map((e) => e.run))) affected.ambiguousHttp = (affected.ambiguousHttp ?? 0) + 1;
    }
    try {
 const response = await originals.fetch.call(this, resource, init);
      if (captured) { captured.status = response.status;captured.headersAt = Math.round(performance.now()); }
      if (captured) void observe(response, run, stream, captured);return response;
} catch (error) { if (stream) audit.endStream(run, stream, errorState(error));throw error; }
  };
  window.fetch = wrappedFetch;
  const dispose = () => {
    disposed = true;audit.stop('paused');clearTimeout(timer);cancelAnimationFrame(frame);
    document.removeEventListener('input', onInput, true);panel.remove();
    for (const reader of readers) void reader.cancel().catch(() => undefined);
    if (window.fetch === wrappedFetch) window.fetch = originals.fetch;
    for (const [key, wrapped] of [['search', wrappedSearch], ['requote', wrappedRequote], ['quoteHistory', wrappedHistory], ['call', wrappedCall]])
      if (AggregatorClient.prototype[key] === wrapped) AggregatorClient.prototype[key] = originals[key];
    if (AggregatorQuoteSource.prototype.quote === wrappedQuote) AggregatorQuoteSource.prototype.quote = originals.quote;
    pending.clear();delete window[slot];
  };
  window[slot] = dispose;import.meta.hot?.dispose(dispose);
}
