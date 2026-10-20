import { checkAborted } from '../async/abort';

const BACKOFF = [15_000, 30_000, 60_000, 120_000, 300_000];
const PROXY_MEMORY_MS = 300_000;

export interface SourceRequestOptions {
  source?: string;
  proxyUrl?: string;
  directTimeoutMs?: number;
  proxyCacheMs?: number;
  timeoutMs?: number;
  retry429?: boolean;
}
export interface HttpValue { text: string; at: number }
interface Health { failures: number; until: number; revision: number; limited: boolean; probe?: symbol }

export class SourceHttpError extends Error {
  constructor(readonly status: number, readonly retryAt?: number, message = `HTTP_${status}`) { super(message); }
}
class NetworkFailure extends Error {}

/** A missing/invalid header uses the caller's fallback; zero is a valid delay. */
export function parseRetryAfter(header: string | null, now = Date.now()): number | undefined {
  if (!header?.trim()) return undefined;
  const value = header.trim();
  if (/^[+\-\d]/.test(value) && !/^\d+$/.test(value)) return undefined;
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(0, delay) : undefined;
}

export function wait(delay: number, signal: AbortSignal): Promise<void> {
  checkAborted(signal);
  return new Promise((resolve, reject) => {
    const cancel = () => { clearTimeout(timer);signal.removeEventListener('abort', cancel);reject(new DOMException('Operation cancelled', 'AbortError')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel);resolve(); }, delay);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
}

/** Public read transport. State is owned by its worker/main-thread instance. */
export class SourceTransport {
  private health = new Map<string, Health>();
  private routes = new Map<string, { until: number; revision: number }>();
  constructor(private readonly fetcher: typeof fetch) {}
  reset() { this.health.clear();this.routes.clear(); }

  async request(url: string, init: RequestInit, signal: AbortSignal, timeoutMs: number,
    failureScope?: string, options: SourceRequestOptions = {}): Promise<HttpValue> {
    const deadline = Date.now() + (options.timeoutMs ?? timeoutMs);
    const host = new URL(url).host;
    const scope = `${host}:${options.source ?? failureScope ?? ''}`;
    const routeKey = `${scope}:${options.proxyUrl ? new URL(options.proxyUrl).origin : ''}`;
    const canFallback = !!options.proxyUrl && (init.method ?? 'GET').toUpperCase() === 'GET';
    const route = this.routes.get(routeKey) ?? { until: 0, revision: 0 };
    if (canFallback) this.routes.set(routeKey, route);
    while (this.routes.size > 64) this.routes.delete(this.routes.keys().next().value!);
    const preferProxy = canFallback && route.until > Date.now();
    const routeRevision = route.revision;
    const budget = { retries: options.retry429 && ['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase()) ? 1 : 0 };
    const send = (proxy: boolean) => this.channel(proxy ? options.proxyUrl! : url, init, signal,
      deadline, `${scope}:${proxy ? 'proxy' : 'direct'}`, proxy, canFallback, options, budget);
    if (preferProxy) return send(true);
    try {
      const result = await send(false);
      route.until = 0;route.revision++;
      return result;
    } catch (error) {
      checkAborted(signal);
      if (!canFallback || !(error instanceof NetworkFailure) || Date.now() >= deadline) throw error;
      const result = await send(true);
      // Only a successful proxy response establishes a working alternative.
      if (route.revision === routeRevision) route.until = Date.now() + PROXY_MEMORY_MS;
      return result;
    }
  }

  private async channel(url: string, init: RequestInit, signal: AbortSignal, deadline: number, key: string,
    proxy: boolean, canFallback: boolean, options: SourceRequestOptions, budget: { retries: number }): Promise<HttpValue> {
    checkAborted(signal);
    const health = this.health.get(key) ?? { failures: 0, until: 0, revision: 0, limited: false };
    this.health.set(key, health);
    // Evict inactive state only; pending recovery must remain exclusive.
    if (this.health.size > 128) for (const [oldKey, value] of this.health) {
      if (oldKey !== key && !value.probe) { this.health.delete(oldKey);break; }
    }
    if (health.until > Date.now() || health.probe) {
      throw new SourceHttpError(health.limited ? 429 : 0, health.until, 'SOURCE_COOLDOWN_RATE_LIMITED');
    }
    const owner = Symbol();
    if (health.failures) health.probe = owner;
    try {
      for (;;) {
        checkAborted(signal);
        const started = Date.now(), revision = health.revision;
        const remaining = deadline - started;
        if (remaining <= 0) throw new NetworkFailure('SOURCE_TIMEOUT');
        const duration = !proxy && canFallback ? Math.min(remaining, options.directTimeoutMs ?? 2000) : remaining;
        try {
          const text = await this.attempt(url, init, signal, duration);
          if (health.revision === revision) { health.failures = 0;health.until = 0;health.limited = false; }
          // The proxy's five-second cache does not make an old observation new.
          // Use a conservative bound without depending on CDN custom headers.
          return { text, at: proxy ? started - (options.proxyCacheMs ?? 0) : Date.now() };
        } catch (error) {
          checkAborted(signal);
          const limited = error instanceof SourceHttpError && error.status === 429;
          const penalize = error instanceof NetworkFailure || error instanceof SourceHttpError && (limited || error.status === 408 || error.status >= 500);
          if (!penalize) throw error;
          const now = Date.now();
          health.failures++;health.revision++;health.limited = limited;
          const fallback = BACKOFF[Math.min(health.failures - 1, BACKOFF.length - 1)];
          const until = error instanceof SourceHttpError && error.retryAt !== undefined ? error.retryAt : now + fallback;
          health.until = Math.max(health.until, until);
          if (!limited || !budget.retries || health.probe && health.probe !== owner) throw error;
          // Positive jitter never retries earlier than Retry-After. Leave time to send.
          const delay = Math.max(0, health.until - now) + 50 + Math.floor(Math.random() * 200);
          if (now + delay + 250 >= deadline) throw error;
          budget.retries--;health.probe = owner;
          await wait(delay, signal);
          // Another in-flight 429 may have extended the shared cooldown.
          while (health.until > Date.now()) {
            const extra = health.until - Date.now();
            if (Date.now() + extra + 250 >= deadline) throw error;
            await wait(extra, signal);
          }
        }
      }
    } finally { if (health.probe === owner) health.probe = undefined; }
  }

  private async attempt(url: string, init: RequestInit, signal: AbortSignal, duration: number): Promise<string> {
    const controller = new AbortController();
    let timedOut = false;
    const cancel = () => controller.abort();
    const timer = setTimeout(() => { timedOut = true;controller.abort(); }, duration);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      checkAborted(signal);
      const response = await this.fetcher(url, { ...init, signal: controller.signal, credentials: 'omit' });
      checkAborted(signal);
      if (!response.ok) {
        const delay = response.status === 429 ? parseRetryAfter(response.headers.get('retry-after')) : undefined;
        void response.body?.cancel().catch(() => {});
        throw new SourceHttpError(response.status, delay === undefined ? undefined : Date.now() + delay);
      }
      const text = await response.text();
      if (text.length > 8 * 1024 * 1024) throw new SourceHttpError(0, undefined, 'RESPONSE_TOO_LARGE');
      checkAborted(controller.signal);
      return text;
    } catch (error) {
      checkAborted(signal);
      if (timedOut) throw new NetworkFailure('SOURCE_TIMEOUT');
      if (error instanceof SourceHttpError) throw error;
      // Only failures from fetch/body transport enter the proxy fallback path.
      throw new NetworkFailure(error instanceof Error ? error.message : 'SOURCE_NETWORK_ERROR');
    } finally { clearTimeout(timer);signal.removeEventListener('abort', cancel); }
  }
}
