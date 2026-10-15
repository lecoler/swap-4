import http from 'node:http';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { TransitError, extractPools, parseRequest } from './pools.mjs';
import { readTransit, closeTransitConnections } from './transport.mjs';
import { createQuote3Handler } from './quote3.mjs';
import { createGraphHandler } from '../graph/query.mjs';
import { createKeyStore } from '../graph/key-config.mjs';
import { createPancakeHandler } from '../pancake/candidates.mjs';
import { createSharedCache } from '../shared/cache.mjs';
import { createMarketRelay } from '../market/relay.mjs';

export { readTransit } from './transport.mjs';

export function createTransitServer({ read = readTransit, now = Date.now, graph, pancake, quote3, market } = {}) {
  let active = 0;
  // Only normalized pool identities, never executable quotes or amounts.
  // Bound memory and don't cache empty/error results.
  const cache = createSharedCache({ now, maxEntries: 32 });
  const handleGraph = createGraphHandler(graph);
  const handlePancake = createPancakeHandler({ now, ...pancake });
  const handleQuote3 = createQuote3Handler({ now, ...quote3 });
  const handleMarket = createMarketRelay(market);
  const server = http.createServer(async (req, res) => {
    const send = (status, body, retryAfter) => {
      if (res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store',
        ...(retryAfter ? { 'retry-after': String(retryAfter) } : {}) });
      res.end(JSON.stringify(body));
    };
    if (req.url.startsWith('/market/')) { await handleMarket(req, res);return; }
    if (req.url.startsWith('/graph/')) { await handleGraph(req, res, send);return; }
    if (req.url === '/pools/quote2' || req.url.startsWith('/pools/quote2?')) { await handlePancake(req, res, send);return; }
    if (req.url === '/pools/quote3' || req.url.startsWith('/pools/quote3?')) { await handleQuote3(req, res, send);return; }
    if (req.method !== 'GET') { send(405, { error: 'METHOD_NOT_ALLOWED' }); return; }
    if (req.url === '/health') { send(200, { service: 'muskswap-transit', status: 'ok' }); return; }
    let request;
    try {
      if (req.url.length > 2048) throw new TransitError('INVALID_PARAMS', 400);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/pools/quote') { send(404, { error: 'NOT_FOUND' }); return; }
      request = parseRequest(url.searchParams);
    } catch { send(400, { error: 'INVALID_PARAMS' }); return; }
    const key = JSON.stringify(request), cached = cache.get(key);
    if (cached) { send(200, cached.value); return; }
    if (active >= 32) { send(503, { error: 'BUSY' }, 1); return; }
    const controller = new AbortController();
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', cancel);
    active++;
    try {
      const result = await cache.run(key, controller.signal, async (signal) => {
        const { body } = await read(request, signal);
        const value = extractPools(body, request);
        return { value, cacheable: value.status === 'ready' };
      });
      send(200, result);
    } catch (error) {
      const known = error instanceof TransitError;
      send(known ? error.status : 502, { error: known ? error.message : 'TRANSIT_UNAVAILABLE' }, known ? error.retryAfter : undefined);
    } finally { active--; res.removeListener('close', cancel); }
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 30_000;
  server.on('close', handleMarket.close);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const store = createKeyStore();
  try { await store.get(); } catch {
    console.error('Graph key configuration unavailable; Graph returns 503 until valid configuration is loaded.');
  }
  const server = createTransitServer({ graph: { store } });
  // Only a local Unix socket is exposed. Nginx owns the public port and rate limit.
  server.listen('/run/muskswap-transit/api.sock');
  const stop = () => { server.close(); server.closeAllConnections(); closeTransitConnections(); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
