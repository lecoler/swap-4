import http from 'node:http';
import https from 'node:https';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { TransitError, extractPools, parseRequest, transitUrl } from './pools.mjs';

const agent = new https.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 4 });

export function readTransit(request, signal, { timeoutMs = 10_000, maxBytes = 2 * 1024 * 1024, transport = https.request } = {}) {
  return new Promise((resolve, reject) => {
    let bytes = 0, response;
    const chunks = [];
    const upstream = transport(transitUrl(request), { method: 'GET', agent, signal,
      headers: { accept: 'application/json', 'accept-encoding': 'identity', 'user-agent': 'MuskSwap-PoolMetadata/1' } }, (res) => {
      response = res;
      if (res.statusCode !== 200) {
        const retry = res.headers['retry-after'];
        const retrySeconds = typeof retry === 'string' && /^\d{1,5}$/.test(retry) ? Number(retry)
          : Math.ceil((Date.parse(retry) - Date.now()) / 1000);
        const retryAfter = Number.isFinite(retrySeconds) && retrySeconds > 0 ? String(retrySeconds) : '1';
        upstream.destroy(new TransitError(res.statusCode === 429 ? 'TRANSIT_RATE_LIMITED' : 'TRANSIT_HTTP_ERROR',
          res.statusCode === 429 ? 429 : 502, res.statusCode === 429 ? retryAfter : undefined));
        res.destroy(); return;
      }
      res.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > maxBytes) { upstream.destroy(new TransitError('TRANSIT_RESPONSE_TOO_LARGE')); res.destroy(); return; }
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        clearTimeout(timer);
        try { resolve({ body: JSON.parse(Buffer.concat(chunks).toString('utf8')), bytes }); } catch { reject(new TransitError('TRANSIT_INVALID_JSON')); }
      });
    });
    // Total deadline includes connection, queue time and body download; no automatic retries.
    const timer = setTimeout(() => { upstream.destroy(new TransitError('TRANSIT_TIMEOUT', 504)); response?.destroy(); }, timeoutMs);
    upstream.on('error', (error) => { clearTimeout(timer); reject(error); });
    upstream.on('close', () => clearTimeout(timer));
    upstream.end();
  });
}

export function createTransitServer({ read = readTransit, now = Date.now } = {}) {
  let active = 0;
  // Only normalized pool identities, never executable quotes or amounts.
  // Bound memory and don't cache empty/error results.
  const cache = new Map();
  const server = http.createServer(async (req, res) => {
    const send = (status, body, retryAfter) => {
      if (res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store',
        ...(retryAfter ? { 'retry-after': String(retryAfter) } : {}) });
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'GET') { send(405, { error: 'METHOD_NOT_ALLOWED' }); return; }
    if (req.url === '/health') { send(200, { service: 'muskswap-transit', status: 'ok' }); return; }
    let request;
    try {
      if (req.url.length > 2048) throw new TransitError('INVALID_PARAMS', 400);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/pools/quote') { send(404, { error: 'NOT_FOUND' }); return; }
      request = parseRequest(url.searchParams);
    } catch { send(400, { error: 'INVALID_PARAMS' }); return; }
    const key = JSON.stringify(request), started = now(), cached = cache.get(key);
    if (cached && started >= cached.at && started - cached.at < 15_000) { send(200, cached.body); return; }
    cache.delete(key);
    if (active >= 32) { send(503, { error: 'BUSY' }, 1); return; }
    const controller = new AbortController();
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', cancel);
    active++;
    try {
      const { body } = await read(request, controller.signal);
      const result = extractPools(body, request);
      if (!controller.signal.aborted && result.status === 'ready') {
        cache.set(key, { at: started, body: result });
        while (cache.size > 32) cache.delete(cache.keys().next().value);
      }
      send(200, result);
    } catch (error) {
      const known = error instanceof TransitError;
      send(known ? error.status : 502, { error: known ? error.message : 'TRANSIT_UNAVAILABLE' }, known ? error.retryAfter : undefined);
    } finally { active--; res.removeListener('close', cancel); }
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 30_000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const server = createTransitServer();
  // Only a local Unix socket is exposed. Nginx owns the public port and rate limit.
  server.listen('/run/muskswap-transit/api.sock');
  const stop = () => { server.close(); server.closeAllConnections(); agent.destroy(); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
