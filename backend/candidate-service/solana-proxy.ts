import type { FastifyInstance } from 'fastify';
import { createSharedCache } from '../shared/cache.mjs';
import { isSolanaPublicKey } from '../../src/ecosystems/solana/domains/address';
import { logReport, type Reporter } from './diagnostics';

const upstreams = {
  '/solana/token': (mint: string) => `https://sol-explorer.pancakeswap.com/api/cached/v1/tokens/metadata/${mint}`,
  '/solana/security': (mint: string) => `https://api.rugcheck.xyz/v1/tokens/${mint}/report`,
};
interface ProxyResponse { status: number; body: string; retryAfter?: string }
interface ProxyOptions { fetcher?: typeof fetch; now?: () => number; timeoutMs?: number; maxBytes?: number; report?: Reporter }

/** Public, single-mint GETs only. Client headers and destinations never reach upstreams. */
export function registerSolanaProxy(app: FastifyInstance, {
  fetcher = fetch, now = Date.now, timeoutMs = 5000, maxBytes = 8 * 1024 * 1024, report = logReport,
}: ProxyOptions = {}) {
  const cache = createSharedCache({ now, ttlMs: 5000, maxEntries: 128, maxBytes: 16 * 1024 * 1024 });
  for (const [route, upstream] of Object.entries(upstreams)) {
    app.get<{ Querystring: { address?: unknown } }>(route, async (request, reply) => {
      const mint = request.query.address;
      reply.header('cache-control', 'no-store');
      if (Object.keys(request.query).length !== 1 || !isSolanaPublicKey(mint))
        return reply.code(400).send({ error: 'INVALID_SOLANA_MINT' });
      const controller = new AbortController();
      const cancel = () => { if (!reply.raw.writableEnded) controller.abort(); };
      reply.raw.once('close', cancel);
      try {
        const value: ProxyResponse = await cache.run(upstream(mint), controller.signal, async (sharedSignal: AbortSignal) => {
          const started = now(), timeout = AbortSignal.timeout(timeoutMs);
          const transport = new AbortController();
          const signal = AbortSignal.any([sharedSignal, timeout, transport.signal]);
          let response: Response | undefined;
          try {
            response = await fetcher(upstream(mint), { method: 'GET', redirect: 'error', signal,
              headers: { accept: 'application/json', 'user-agent': 'MuskSwap-SolanaMetadata/1' } });
            if (response.status !== 200) {
              const status = response.status >= 400 && response.status <= 599 ? response.status : 502;
              const retry = response.headers.get('retry-after');
              const retryAfter = retry && (/^\d{1,8}$/.test(retry) || /^[A-Za-z]{3}, /.test(retry) && Number.isFinite(Date.parse(retry))) ? retry : undefined;
              report('SOLANA_PROXY_HTTP_ERROR', { reason: 'HTTP_ERROR', source: route, status, elapsedMs: now() - started });
              return { value: { status, body: JSON.stringify({ error: 'SOLANA_UPSTREAM_ERROR' }), retryAfter }, cacheable: false };
            }
            const reader = response.body?.getReader();
            if (!reader) throw Error('INVALID_JSON');
            const chunks: Uint8Array[] = [];let size = 0;
            try {
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (size > maxBytes) throw Error('RESPONSE_TOO_LARGE');
                chunks.push(value);
              }
            } finally { reader.releaseLock(); }
            const body = Buffer.concat(chunks).toString('utf8');
            const json: unknown = JSON.parse(body);
            if (!json || typeof json !== 'object') throw Error('INVALID_JSON');
            return { value: { status: 200, body } };
          } catch (error) {
            if (sharedSignal.aborted) throw error;
            const reason = timeout.aborted ? 'TIMEOUT' : error instanceof SyntaxError ? 'INVALID_JSON'
              : error instanceof Error && ['RESPONSE_TOO_LARGE', 'INVALID_JSON'].includes(error.message) ? error.message : 'NETWORK_ERROR';
            report('SOLANA_PROXY_FAILED', { reason, source: route, elapsedMs: now() - started });
            return { value: { status: timeout.aborted ? 504 : 502, body: JSON.stringify({ error: 'SOLANA_UPSTREAM_ERROR' }) }, cacheable: false };
          } finally { transport.abort(); }
        });
        if (value.retryAfter) reply.header('retry-after', value.retryAfter);
        return reply.code(value.status).type('application/json; charset=utf-8').send(value.body);
      } finally { reply.raw.removeListener('close', cancel); }
    });
  }
}
