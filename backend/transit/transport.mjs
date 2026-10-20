import https from 'node:https';
import { TransitError, transitUrl } from './pools.mjs';

const agent = new https.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 4 });
export const closeTransitConnections = () => agent.destroy();

// Both destinations are fixed here; no client URL or credentials are accepted.
export function readTransit(request, signal, { timeoutMs = 10_000, maxBytes = 2 * 1024 * 1024,
  transport = https.request, tokenPocket = false, connectionAgent = agent } = {}) {
  const url = transitUrl(request);
  if (tokenPocket) { url.hostname = 'aggserver.mytokenpocket.vip';url.searchParams.set('liquiditySources', ''); }
  return new Promise((resolve, reject) => {
    let bytes = 0, response;
    const chunks = [];
    const upstream = transport(url, { method: 'GET', agent: connectionAgent, family: 4, signal,
      headers: { accept: 'application/json', 'accept-encoding': 'identity', 'user-agent': 'MuskSwap-PoolMetadata/1' } }, (res) => {
      response = res;
      if (res.statusCode !== 200) {
        const retry = res.headers['retry-after'];
        const retrySeconds = typeof retry === 'string' && /^\d{1,5}$/.test(retry) ? Number(retry)
          : Math.ceil((Date.parse(retry) - Date.now()) / 1000);
        const retryAfter = Number.isFinite(retrySeconds) && retrySeconds > 0 ? String(retrySeconds) : '1';
        const status = tokenPocket && res.statusCode >= 400 && res.statusCode <= 599 ? res.statusCode
          : res.statusCode === 429 ? 429 : 502;
        upstream.destroy(Object.assign(new TransitError(res.statusCode === 429 ? 'TRANSIT_RATE_LIMITED' : 'TRANSIT_HTTP_ERROR',
          status, res.statusCode === 429 ? retryAfter : undefined),
        { upstreamStatus: res.statusCode, upstreamRetryAfter: typeof retry === 'string' ? retry : undefined }));
        res.destroy();return;
      }
      res.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          const error = new TransitError('TRANSIT_RESPONSE_TOO_LARGE');reject(error);upstream.destroy(error);res.destroy();return;
        }
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        clearTimeout(timer);
        try { resolve({ body: JSON.parse(Buffer.concat(chunks).toString('utf8')), bytes }); } catch { reject(new TransitError('TRANSIT_INVALID_JSON')); }
      });
    });
    // Total deadline includes connection, queue time and body download; no automatic retries.
    const timer = setTimeout(() => {
      const error = new TransitError('TRANSIT_TIMEOUT', 504);reject(error);upstream.destroy(error);response?.destroy();
    }, timeoutMs);
    upstream.on('error', (error) => { clearTimeout(timer);reject(error); });
    upstream.on('close', () => clearTimeout(timer));upstream.end();
  });
}
