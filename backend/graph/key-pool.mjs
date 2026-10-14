import { GraphError, retrySeconds } from './errors.mjs';

function waitForProbe(promise, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => { cleanup();reject(new GraphError('SUBGRAPH_CANCELLED', 499)); };
    const cleanup = () => signal.removeEventListener('abort', cancel);
    if (signal.aborted) { cancel();return; }
    signal.addEventListener('abort', cancel, { once: true });
    promise.then(() => { cleanup();resolve(); }, () => { cleanup();resolve(); });
  });
}

// One shared pool per Node process. read still receives the credential only internally.
export function createGraphKeyReader({ store, read, now = Date.now, timeoutMs = 9500, quotaRetryMs = 3600000 }) {
  let config, entries = [], current;
  const refresh = async () => {
    const loaded = await store.get();
    if (loaded !== config) {
      config = loaded;
      entries = loaded.keys.map((key) => ({ key, until: 0, verified: false, probe: undefined, revision: 0 }));
      current = entries[0];
    }
  };
  return async (id, _clientAuthorization, body, signal) => {
    const controller = new AbortController(), deadline = now() + timeoutMs;
    const cancel = () => controller.abort();
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    const timer = setTimeout(cancel, timeoutMs);
    const attempted = new Set();
    const check = () => {
      if (signal.aborted) throw new GraphError('SUBGRAPH_CANCELLED', 499);
      if (controller.signal.aborted || now() >= deadline) throw new GraphError('SUBGRAPH_TIMEOUT', 504);
    };
    try {
      await refresh();
      // Cap attempts even if config changes during a request. Each actual key at most once.
      const maxAttempts = entries.length;
      while (attempted.size < maxAttempts) {
        check();
        const available = (entry) => !attempted.has(entry.key) && entry.until <= now();
        const entry = current && entries.includes(current) && available(current) ? current : entries.find(available);
        if (!entry) break;
        if (entry.probe) { await waitForProbe(entry.probe, controller.signal);continue; }
        let release, ownedProbe;
        if (!entry.verified || entry.until > 0) {
          ownedProbe = new Promise((resolve) => { release = resolve; });entry.probe = ownedProbe;
        }
        const revision = entry.revision;
        attempted.add(entry.key);
        try {
          check();
          const result = await read(id, `Bearer ${entry.key}`, body, controller.signal, { timeoutMs: Math.max(1, deadline - now()) });
          check();
          // A late success cannot clear a newer failure, removed key, or replacement config.
          if (entries.includes(entry) && entry.revision === revision) {
            entry.verified = true;entry.until = 0;current = entry;
          }
          return result;
        } catch (error) {
          check();
          if (!(error instanceof GraphError)) throw new GraphError('SUBGRAPH_UNAVAILABLE');
          if (entries.includes(entry)) {
            if (error.keyFailure === 'invalid' || error.keyFailure === 'quota') {
              entry.revision++;entry.verified = false;
              entry.until = error.keyFailure === 'invalid' ? Infinity
                : Math.max(entry.until, now() + (retrySeconds(error.retryAfter, now()) ?? quotaRetryMs / 1000) * 1000);
            } else if (error.status === 429) {
              entry.revision++;entry.verified = false;
              entry.until = Math.max(entry.until, now() + Math.max(1, retrySeconds(error.retryAfter, now()) ?? 15) * 1000);
            }
          }
          // Ordinary rate limits/query errors/network errors never trigger an immediate retry.
          if (!error.keyFailure) throw error;
        } finally { if (entry.probe === ownedProbe) entry.probe = undefined;release?.(); }
      }
      const recoveries = entries.map((entry) => entry.until).filter((until) => Number.isFinite(until) && until > now());
      throw new GraphError('SUBGRAPH_KEYS_UNAVAILABLE', 503,
        recoveries.length ? String(Math.max(1, Math.ceil((Math.min(...recoveries) - now()) / 1000))) : undefined);
    } catch (error) {
      check();
      if (error instanceof GraphError) throw error;
      throw new GraphError('SUBGRAPH_UNAVAILABLE');
    } finally { clearTimeout(timer);signal.removeEventListener('abort', cancel); }
  };
}
