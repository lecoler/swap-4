import { checkAborted } from '../async/abort';

export interface HttpValue { text: string; at: number }
interface Flight { promise: Promise<HttpValue>; controller: AbortController; users: number }
interface Health { failures: number; until: number; probe: boolean; revision: number }
const BACKOFF = [15_000, 30_000, 60_000, 120_000, 300_000];

/** Shared transport policy. No timers retry a source without an active consumer. */
export class SourceHttp {
  private cache = new Map<string, HttpValue>();
  private pending = new Map<string, Flight>();
  private health = new Map<string, Health>();
  private rateLimits = new Map<string, number>();
  constructor(private readonly fetcher: typeof fetch = (...args) => fetch(...args), private readonly timeoutMs = 10_000) {}
  async read(url: string, init: RequestInit, signal: AbortSignal, ttl: number): Promise<string> {
    return (await this.response(url, init, signal, ttl)).text;
  }
  async response(url: string, init: RequestInit, signal: AbortSignal, ttl: number, failureScope?: string): Promise<HttpValue> {
    checkAborted(signal);
    const key = JSON.stringify([url, init.method ?? 'GET', init.body ?? '', init.headers]);
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < ttl) return cached;
    let flight = this.pending.get(key);
    if (!flight || flight.controller.signal.aborted) {
      const host = new URL(url).host;
      if ((this.rateLimits.get(host) ?? 0) > Date.now()) throw new Error('SOURCE_COOLDOWN_RATE_LIMITED');
      const healthKey = failureScope ? `${host}:${failureScope}` : host;
      const health = this.health.get(healthKey) ?? { failures: 0, until: 0, probe: false, revision: 0 };
      this.health.set(healthKey, health);
      if (health.until > Date.now() || health.probe) throw new Error('SOURCE_COOLDOWN_RATE_LIMITED');
      const probing = health.failures > 0, revision = health.revision;
      if (probing) health.probe = true;
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true;controller.abort(); }, this.timeoutMs);
      const entry: Flight = { controller, users: 0, promise: undefined! };
      entry.promise = (async () => {
        let penalize = true, retryAfter = 0, limited = false;
        try {
          const response = await this.fetcher(url, { ...init, signal: controller.signal, credentials: 'omit' });
          if (!response.ok) {
            limited = response.status === 429;
            penalize = response.status === 429 || response.status === 408 || response.status >= 500;
            const header = response.headers.get('retry-after');
            if (response.status === 429 && header) retryAfter = /^\d+$/.test(header)
              ? Number(header) * 1000 : Math.max(0, Date.parse(header) - Date.now()) || 0;
            throw new Error(`HTTP_${response.status}`);
          }
          const text = await response.text();
          if (text.length > 8 * 1024 * 1024) throw new Error('RESPONSE_TOO_LARGE');
          checkAborted(controller.signal);
          const value = { text, at: Date.now() };
          if (ttl > 0) {
            this.cache.set(key, value);
            while (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!);
          }
          // A late success from before another request failed must not lift its cooldown.
          if (health.revision === revision) { health.failures = 0;health.until = 0; }
          return value;
        } catch (error) {
          if (penalize && (!controller.signal.aborted || timedOut)) {
            health.failures++;health.revision++;
            health.until = Date.now() + Math.max(retryAfter, BACKOFF[Math.min(health.failures - 1, BACKOFF.length - 1)]);
            // Proxy aliases isolate upstream failures, but share the origin's rate quota.
            if (limited) this.rateLimits.set(host, Math.max(this.rateLimits.get(host) ?? 0, health.until));
          }
          if (timedOut) throw Object.assign(new Error('SOURCE_TIMEOUT'), { cause: error });
          throw error;
        } finally {
          clearTimeout(timer);if (probing) health.probe = false;
          if (this.pending.get(key) === entry) this.pending.delete(key);
        }
      })();
      flight = entry;this.pending.set(key, entry);
    }
    const shared = flight;shared.users++;
    return new Promise((resolve, reject) => {
      let settled = false;
      const release = () => {
        if (settled) return false;settled = true;signal.removeEventListener('abort', abort);
        if (--shared.users === 0) shared.controller.abort();return true;
      };
      const abort = () => { if (release()) reject(new DOMException('Source request cancelled', 'AbortError')); };
      signal.addEventListener('abort', abort);
      shared.promise.then((value) => { if (release()) resolve(value); }, (error) => { if (release()) reject(error); });
      if (signal.aborted) abort();
    });
  }
}
