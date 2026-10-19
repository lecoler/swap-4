import { describe, expect, it } from 'vitest';
import { QuoteAudit, normalizedAmount, formatAtomicAmount, countCandidatePaths } from '../../scripts/performance/quote-audit.mjs';

const context = { chainId: 56, tokenIn: '0xaaa', tokenOut: '0xbbb', mode: 'EI', amount: '50' };
const quote = { input: '50000000000000000000', output: '92514290786166181795110', outputDecimals: 18, evaluationComplete: true };
const group = (revision = 'r1', branches = 2) => ({ id: 'route', revision,
  group: { roots: [0n], nodes: [{ leg: 0n, next: Array.from({ length: branches }, (_, i) => BigInt(i + 1)) },
    ...Array.from({ length: branches }, (_, i) => ({ leg: BigInt(i + 1), next: [] }))] } });
function setup() {
  let time = 1000;const audit = new QuoteAudit(() => time), run = audit.start(context);
  return { audit, run, at: value => { time = 1000 + value; }, result: () => audit.report()[0] };
}

describe('browser quote audit measurement', () => {
  it('compares exact decimals without floating point or trailing-zero mismatches', () => {
    expect(normalizedAmount('00050.000')).toBe('50');
    expect(normalizedAmount('0.000000000000000001')).toBe('0.000000000000000001');
    expect(normalizedAmount('1e-18')).toBeNull();
    expect(formatAtomicAmount(quote.output, 18)).toBe('92514.29078616618179511');
    const { audit } = setup();
    expect(audit.attempt({ ...context, amount: '50.000' })).toBeDefined();
    expect(audit.attempt({ ...context, amount: '50.000000000000000001' })).toBeUndefined();
  });

  it('keeps cancellation pending until a replacement fully consumes the stream', () => {
    const { audit, run, at, result } = setup();
    const abandoned = audit.attempt(context), oldStream = audit.stream(abandoned);
    at(100);audit.endStream(run, oldStream, 'aborted');audit.endAttempt(abandoned, 'aborted');
    expect(result().completeMs).toBeNull();
    const replacement = audit.attempt(context), stream = audit.stream(replacement);
    at(200);audit.candidates(run, stream, [group()]);audit.progress(replacement, quote);
    audit.display('93254.405');
    at(500);audit.endStream(run, stream, 'ended', true);
    expect(result().completeMs).toBeNull();
    at(700);audit.endAttempt(replacement, 'ok', quote);audit.seal();
    expect(result()).toMatchObject({ status: 'complete', firstDisplayMs: 200, firstQuoteMs: 200,
      completeMs: 700, backendRequests: 2, backendPaths: '2' });
  });

  it('does not let a cached fixed refresh finish an in-flight full quote', () => {
    const { audit, run, at, result } = setup();
    const full = audit.attempt(context), stream = audit.stream(full);
    const fixed = audit.attempt(context);at(100);audit.endAttempt(fixed, 'ok', quote);
    expect(result().completeMs).toBeNull();
    at(500);audit.endStream(run, stream, 'ended', true);audit.endAttempt(full, 'ok', quote);
    expect(result()).toMatchObject({ status: 'complete', completeMs: 500 });
  });

  it('labels cache-only results without inventing full-search duration', () => {
    const { audit, at, result } = setup(), attempt = audit.attempt(context);
    at(305);audit.endAttempt(attempt, 'ok', quote);audit.display('93254.405');audit.stop();
    expect(result()).toMatchObject({ status: 'cached-only', firstQuoteMs: 305, completeMs: null, backendRequests: 0 });
  });

  it('separates incremental source stages, Gas continuations and HTTP retries', () => {
    const { audit, run, result } = setup(), attempt = audit.attempt(context);
    const stream = audit.stream(attempt);audit.candidates(run, stream, [group()]);
    for (let n = 0; n < 3; n++) {
      const stage = audit.stage(attempt, 'layered', 1);
      const call = audit.call(attempt, stage, 'layered', 'quote');audit.http(run, call);
      if (!n) audit.http(run, call); // transport retry, not another contract-level continuation
      audit.endCall(run, call, 'ok');
      if (n === 2) {
        const next = audit.call(attempt, stage, 'layered', 'quote', { continuation: true });
        audit.http(run, next);audit.endCall(run, next, 'ok');
      }
      audit.endStage(run, stage, 'complete');
    }
    const fixed = audit.call(attempt, undefined, 'fixed', 'requote');audit.http(run, fixed);audit.endCall(run, fixed, 'ok');
    audit.endStream(run, stream, 'ended', true);audit.endAttempt(attempt, 'ok', quote);
    expect(result()).toMatchObject({ layeredCalls: 4, layeredHttp: 5, layeredStages: 3, gasContinuations: 1, fixedCalls: 1, fixedHttp: 1 });
  });

  it('counts actual DAG paths and replaces group revisions rather than double-counting them', () => {
    expect(countCandidatePaths(group().group)).toBe(2n);
    const { audit, run, result } = setup(), attempt = audit.attempt(context), stream = audit.stream(attempt);
    audit.candidates(run, stream, [group()]);audit.candidates(run, stream, [group('r2', 3)]);
    audit.candidates(run, stream, [group('r2', 3)]);
    expect(result()).toMatchObject({ backendGroups: 1, backendPaths: '3' });
    expect(() => countCandidatePaths({ roots: [0], nodes: [{ next: [0] }] })).toThrow('AUDIT_INVALID_CANDIDATE_GRAPH');
  });

  it('keeps incomplete and truncated streams out of successful full timings', () => {
    for (const state of ['failed', 'truncated', 'aborted', 'ended']) {
      const { audit, run, result } = setup(), attempt = audit.attempt(context), stream = audit.stream(attempt);
      audit.endStream(run, stream, state, false);audit.endAttempt(attempt, 'ok', quote);
      expect(result()).toMatchObject({ status: 'incomplete', completeMs: null });
    }
  });

  it('excludes stale display and separates formula preview from confirmed quote', () => {
    let time = 0;const audit = new QuoteAudit(() => time);
    audit.start({ ...context, initialDisplay: '999' });audit.display('999');
    expect(audit.report()[0].firstDisplayMs).toBeNull();
    time = 50;audit.display('');audit.display('99');
    const attempt = audit.attempt(context);time = 200;audit.progress(attempt, quote);audit.display('100');
    expect(audit.report()[0]).toMatchObject({ firstDisplayMs: 50, firstQuoteMs: 200, firstConfirmedDisplayMs: 200 });
  });

  it('isolates late results from a previous pair, amount and quote side', () => {
    const { audit, run } = setup(), attempt = audit.attempt(context), stream = audit.stream(attempt);
    audit.start({ ...context, mode: 'EO', amount: '92514.290786' });
    audit.candidates(run, stream, [group()]);audit.endAttempt(attempt, 'ok', quote);
    expect(audit.attempt(context)).toBeUndefined();
    expect(audit.report()[0]).toMatchObject({ status: 'superseded', completeMs: null, backendPaths: '0' });
    expect(audit.report()[1]).toMatchObject({ mode: 'EO', backendRequests: 0, quote: null });
  });

  it('retains reports across reads and only exports allowed quote fields', () => {
    const { audit } = setup(), attempt = audit.attempt(context);
    audit.progress(attempt, { ...quote, endpoint: 'PRIVATE_ENDPOINT', account: 'PRIVATE_ACCOUNT', apiKey: 'PRIVATE_KEY' });
    const report = JSON.stringify(audit.report());
    expect(report).not.toContain('PRIVATE_');
    expect(JSON.stringify(audit.report())).toBe(report);
    audit.stop();expect(audit.report()).toHaveLength(1);
  });

  it('does not turn an aborted attempt into a 30-second full quote', () => {
    const { audit, at, result } = setup(), attempt = audit.attempt(context);
    at(606);audit.endAttempt(attempt, 'aborted');at(30000);audit.stop('timeout');
    expect(result()).toMatchObject({ status: 'cancelled-no-replacement', stoppedMs: 30000, completeMs: null });
  });
});
