// Measurement only: no network, configuration loading, timers or application mutations.
export function normalizedAmount(value) {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(String(value).trim());
  if (!match) return null;
  const whole = match[1].replace(/^0+(?=\d)/, '');
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

export function formatAtomicAmount(value, decimals) {
  const digits = BigInt(value).toString().padStart(decimals + 1, '0');
  return normalizedAmount(decimals ? `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}` : digits);
}

/** Count terminal paths in the actual DAG, without multiplying unrelated legs. */
export function countCandidatePaths(group) {
  const memo = new Map(), visiting = new Set();
  const count = (raw) => {
    const index = Number(raw), node = group.nodes[index];
    if (!node || visiting.has(index)) throw Error('AUDIT_INVALID_CANDIDATE_GRAPH');
    if (memo.has(index)) return memo.get(index);
    visiting.add(index);
    const total = node.next.length ? node.next.reduce((n, next) => n + count(next), 0n) : 1n;
    visiting.delete(index);memo.set(index, total);return total;
  };
  return group.roots.reduce((n, root) => n + count(root), 0n);
}

export class QuoteAudit {
  constructor(clock = () => performance.now()) { this.clock = clock;this.runs = []; }
  elapsed(run) { return Math.round(this.clock() - run.start); }
  live(run) { return run === this.active && !run.finished; }
  start(input) {
    this.stop('superseded');
    const amount = normalizedAmount(input.amount);
    if (!amount || amount === '0') return;
    const run = { id: this.runs.length + 1, start: this.clock(), chainId: input.chainId,
      tokenIn: input.tokenIn.toLowerCase(), tokenOut: input.tokenOut.toLowerCase(), mode: input.mode, amount,
      initialDisplay: input.initialDisplay ?? '', displayCleared: !input.initialDisplay,
      attempts: [], streams: [], stages: [], calls: [], groups: new Map(), finished: false };
    this.runs.push(run);this.active = run;return run;
  }
  matches(run, context) {
    const matches = this.live(run) && (run.chainId === undefined || run.chainId === context.chainId) && run.tokenIn === context.tokenIn.toLowerCase()
      && run.tokenOut === context.tokenOut.toLowerCase() && run.mode === context.mode
      && run.amount === normalizedAmount(context.amount);
    if (matches && run.chainId === undefined) run.chainId = context.chainId;
    return matches;
  }
  attempt(context, firstOnly = false) {
    const run = this.active;
    if (!run || !this.matches(run, context)) return;
    if (run.status) { delete run.status;delete run.completeMs;delete run.settledMs; }
    const attempt = { run, id: run.attempts.length + 1, startMs: this.elapsed(run), firstOnly, state: 'pending' };
    run.attempts.push(attempt);return attempt;
  }
  progress(attempt, quote) {
    const run = attempt.run;
    if (!this.live(run)) return;
    run.firstQuoteMs ??= this.elapsed(run);
    // Explicit allowlist: never retain the quote context, calldata, wallet or error objects.
    run.quote = { input: String(quote.input), output: String(quote.output), outputDecimals: quote.outputDecimals,
      routeHash: quote.routeHash, evaluationComplete: quote.evaluationComplete };
    attempt.evaluationComplete = quote.evaluationComplete;
  }
  endAttempt(attempt, state, quote) {
    if (!this.live(attempt.run)) return;
    if (quote) this.progress(attempt, quote);
    attempt.state = state;attempt.endMs = this.elapsed(attempt.run);
    this.checkComplete(attempt.run);
  }
  display(value) {
    const run = this.active;
    if (!run || run.finished) return;
    if (!value) run.displayCleared = true;
    const amount = normalizedAmount(value);
    if (!amount || amount === '0' || (!run.displayCleared && value === run.initialDisplay)) return;
    run.firstDisplayMs ??= this.elapsed(run);
    if (run.firstQuoteMs !== undefined) run.firstConfirmedDisplayMs ??= this.elapsed(run);
    run.display = value;
  }
  stream(attempt) {
    if (!this.live(attempt.run)) return;
    const stream = { attempt: attempt.id, startMs: this.elapsed(attempt.run), state: 'pending', events: 0, groups: new Map() };
    attempt.run.streams.push(stream);return stream;
  }
  candidates(run, stream, groups) {
    if (!this.live(run) || stream.state !== 'pending') return;
    stream.firstMs ??= this.elapsed(run);stream.events++;
    for (const group of groups) {
      const entry = { revision: group.revision, paths: countCandidatePaths(group.group), attempt: stream.attempt };
      stream.groups.set(group.id, entry);
      // A late, cancelled request must not overwrite a replacement's group revision.
      if ((run.groups.get(group.id)?.attempt ?? 0) <= stream.attempt) run.groups.set(group.id, entry);
    }
  }
  endStream(run, stream, state, complete = false) {
    if (!this.live(run) || stream.state !== 'pending') return;
    stream.state = state;stream.complete = complete;stream.endMs = this.elapsed(run);this.checkComplete(run);
  }
  stage(attempt, kind, groups = 0) {
    if (!this.live(attempt.run)) return;
    const stage = { id: attempt.run.stages.length + 1, attempt: attempt.id, kind, groups,
      startMs: this.elapsed(attempt.run), state: 'pending' };
    attempt.run.stages.push(stage);return stage;
  }
  endStage(run, stage, state) {
    if (!this.live(run)) return;
    stage.state = state;stage.endMs = this.elapsed(run);this.checkComplete(run);
  }
  call(attempt, stage, kind, method, details = {}) {
    if (!this.live(attempt.run)) return;
    const call = { attempt: attempt.id, stage: stage?.id, kind, method, startMs: this.elapsed(attempt.run),
      state: 'pending', httpRequests: 0, groups: details.groups, legs: details.legs, continuation: details.continuation ?? false };
    attempt.run.calls.push(call);return call;
  }
  http(run, call) { if (this.live(run)) call.httpRequests++; }
  endCall(run, call, state, result = {}) {
    if (!this.live(run)) return;
    Object.assign(call, { state, endMs: this.elapsed(run), status: result.status,
      evaluationComplete: result.evaluationComplete, nextGroup: result.nextGroup, probes: result.probes });
  }
  checkComplete(run) {
    if (!this.live(run)) return;
    const main = run.attempts.filter(a => !a.firstOnly);
    if (!main.length || main.some(a => a.state === 'pending') || run.streams.some(s => s.state === 'pending')
      || run.stages.some(s => s.state === 'pending') || run.calls.some(c => c.state === 'pending')) return;
    const last = [...main].reverse().find(a => run.streams.some(s => s.attempt === a.id));
    if (!last || last.state === 'aborted') return; // Abort awaits replacement; cache-only is never full completion.
    const streams = run.streams.filter(s => s.attempt === last.id);
    const complete = streams.every(s => s.state === 'ended' && s.complete) && last.evaluationComplete === true;
    run.settledMs = this.elapsed(run);run.status = last.state === 'failed' ? 'failed' : complete ? 'complete' : 'incomplete';
    if (run.status === 'complete') run.completeMs = run.settledMs;
    // Let the next frame observe the rendered result before sealing the record.
  }
  seal() { if (this.active?.status) this.active.finished = true; }
  stop(reason = 'paused') {
    const run = this.active;
    if (!run || run.finished) return;
    run.stoppedMs = this.elapsed(run);run.finished = true;
    if (run.status) return;
    const main = run.attempts.filter(a => !a.firstOnly), last = main.at(-1);
    run.status = !run.streams.length && last?.state === 'ok' ? 'cached-only'
      : last?.state === 'aborted' && main.every(a => a.state === 'aborted') ? 'cancelled-no-replacement' : reason;
  }
  report() {
    const sumPaths = (groups) => [...groups.values()].reduce((n, g) => n + g.paths, 0n).toString();
    return this.runs.map(run => {
      const layered = run.calls.filter(c => c.kind === 'layered'), path = run.calls.filter(c => c.kind === 'path');
      const fixed = run.calls.filter(c => c.kind === 'fixed');
      return { id: run.id, chainId: run.chainId, tokenIn: run.tokenIn, tokenOut: run.tokenOut, mode: run.mode, amount: run.amount,
        status: run.status ?? 'pending', finished: run.finished, cacheCondition: 'natural-uncontrolled',
        firstDisplayMs: run.firstDisplayMs ?? null, firstQuoteMs: run.firstQuoteMs ?? null,
        firstConfirmedDisplayMs: run.firstConfirmedDisplayMs ?? null, completeMs: run.completeMs ?? null,
        stoppedMs: run.stoppedMs ?? null, quote: run.quote ?? null,
        settledMs: run.settledMs ?? null, ambiguousHttp: run.ambiguousHttp ?? 0,
        eoTargetFromRawQuote: run.quote ? formatAtomicAmount(run.quote.output, run.quote.outputDecimals) : null,
        backendRequests: run.streams.length, backendGroups: run.groups.size, backendPaths: sumPaths(run.groups),
        layeredCalls: layered.length, layeredHttp: layered.reduce((n, c) => n + c.httpRequests, 0),
        layeredStages: new Set(layered.map(c => c.stage)).size,
        gasContinuations: layered.filter(c => c.continuation).length,
        legacyPathCalls: path.length, legacyPathHttp: path.reduce((n, c) => n + c.httpRequests, 0),
        fixedCalls: fixed.length, fixedHttp: fixed.reduce((n, c) => n + c.httpRequests, 0),
        attempts: run.attempts.map(({ run: _run, ...a }) => a),
        streams: run.streams.map(({ groups, ...s }) => ({ ...s, groups: groups.size, paths: sumPaths(groups) })),
        stages: run.stages.map(s => ({ ...s })), calls: run.calls.map(c => ({ ...c })) };
    });
  }
}
