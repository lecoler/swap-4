import { checkAborted } from '../async/abort';
import { SourceTransport, type HttpValue, type SourceRequestOptions } from './source-transport';

export type { HttpValue, SourceRequestOptions } from './source-transport';
export { SourceHttpError } from './source-transport';
export { marketSourceOptions } from './market-source-options';
interface Flight { promise: Promise<HttpValue>; controller: AbortController; users: number }

/** Shared transport policy. No timers retry a source without an active consumer. */
export class SourceHttp {
  private cache = new Map<string, HttpValue>();
  private pending = new Map<string, Flight>();
  private transport: SourceTransport;
  constructor(fetcher: typeof fetch = (...args) => fetch(...args), private readonly timeoutMs = 10_000) { this.transport = new SourceTransport(fetcher); }
  reset() {
    for (const flight of this.pending.values()) flight.controller.abort();
    this.pending.clear();this.cache.clear();this.transport.reset();
  }
  async read(url: string, init: RequestInit, signal: AbortSignal, ttl: number): Promise<string> {
    return (await this.response(url, init, signal, ttl)).text;
  }
  async response(url: string, init: RequestInit, signal: AbortSignal, ttl: number, failureScope?: string, options: SourceRequestOptions = {}): Promise<HttpValue> {
    checkAborted(signal);
    const key = JSON.stringify([url, init.method ?? 'GET', init.body ?? '', init.headers, failureScope, options]);
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < ttl) return cached;
    let flight = this.pending.get(key);
    if (!flight || flight.controller.signal.aborted) {
      const controller = new AbortController();
      const entry: Flight = { controller, users: 0, promise: undefined! };
      entry.promise = (async () => {
        try {
          const value = await this.transport.request(url, init, controller.signal, this.timeoutMs, failureScope, options);
          checkAborted(controller.signal);
          if (ttl > 0) {
            this.cache.set(key, value);
            while (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!);
          }
          return value;
        } finally {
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
