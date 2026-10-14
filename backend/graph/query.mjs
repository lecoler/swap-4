import https from 'node:https';
import { createHash } from 'node:crypto';
import { GraphError, keyFailureOf, retrySeconds } from './errors.mjs';
import { createKeyStore } from './key-config.mjs';
import { createGraphKeyReader } from './key-pool.mjs';
import { createSharedCache } from '../shared/cache.mjs';

export { GraphError } from './errors.mjs';

const agent = new https.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 8 });
const meta = '_meta { hasIndexingErrors block { timestamp } }';
const query = (fields) => `{${meta} ${fields.join(' ')}}`;
// Low-level transport: the caller is either the server-owned key pool or an explicit diagnostic.
export function readGraph(id, authorization, body, signal, { transport = https.request, timeoutMs = 9500 } = {}) {
  return new Promise((resolve, reject) => {
    if (!authorization) { reject(new GraphError('SUBGRAPH_KEYS_UNAVAILABLE', 503));return; }
    const url = new URL(`https://gateway.thegraph.com/api/subgraphs/id/${id}`);
    const upstream = transport(url, { method: 'POST', agent, family: 4, signal,
      headers: { authorization, 'content-type': 'application/json', accept: 'application/json',
        'accept-encoding': 'identity', 'user-agent': 'MuskSwap-PoolMetadata/1' } }, (res) => {
      if (res.statusCode === 429 || ![200, 400, 401, 402, 403].includes(res.statusCode)) {
        upstream.destroy(new GraphError('SUBGRAPH_HTTP_ERROR', res.statusCode === 429 ? 429 : 502,
          res.statusCode === 429 ? String(retrySeconds(res.headers['retry-after']) ?? 15) : undefined));res.destroy();return;
      }
      const chunks = [];let bytes = 0;
      res.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > 2 * 1024 * 1024) { upstream.destroy(new GraphError('SUBGRAPH_RESPONSE_TOO_LARGE'));res.destroy();return; }
        chunks.push(chunk);
      });
      res.on('error', () => reject(new GraphError('SUBGRAPH_UNAVAILABLE')));
      res.on('end', () => {
        clearTimeout(timer);
        let result;
        try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { reject(new GraphError('SUBGRAPH_QUERY_FAILED'));return; }
        const failure = keyFailureOf(res.statusCode, result);
        if (failure) {
          const retry = retrySeconds(res.headers['retry-after']);
          reject(new GraphError('SUBGRAPH_CREDENTIAL_UNAVAILABLE', 503,
            retry === undefined ? undefined : String(retry), failure));return;
        }
        try {
          if (res.statusCode !== 200 || !result?.data || result.errors?.length || result.data._meta?.hasIndexingErrors) throw new GraphError('SUBGRAPH_QUERY_FAILED');
          resolve(result);
        } catch { reject(new GraphError('SUBGRAPH_QUERY_FAILED')); }
      });
    });
    const timer = setTimeout(() => upstream.destroy(new GraphError('SUBGRAPH_TIMEOUT', 504)), timeoutMs);
    upstream.on('error', (error) => {
      clearTimeout(timer);
      reject(error instanceof GraphError ? error : new GraphError(signal.aborted ? 'SUBGRAPH_CANCELLED' : 'SUBGRAPH_UNAVAILABLE', signal.aborted ? 499 : 502));
    });
    upstream.on('close', () => clearTimeout(timer));
    upstream.end(body);
  });
}

function planOf(body) {
  const length = body?.extensions?.commonPools;
  if (length === undefined) return;
  const fail = () => { throw new GraphError('INVALID_COMMON_QUERY', 400); };
  const prefix = `{${meta} `;
  if (!Number.isInteger(length) || length <= 0 || typeof body.query !== 'string'
    || !body.query.startsWith(prefix) || !body.query.endsWith('}')
    || Object.keys(body).some((key) => !['query', 'extensions'].includes(key))) fail();
  const fields = body.query.slice(prefix.length, -1);
  if (length > fields.length) fail();
  const common = fields.slice(0, length), scoped = fields.slice(length).trimStart();
  const entity = '(?:pairs|pools|liquidityPools|lbpairs)', scopedAlias = '(?:known|pair\\d+|endpoint\\d+[ab]?)';
  if (!common.endsWith('}') || !new RegExp(`^common\\d+:${entity}\\(`).test(common)
    || (scoped && !new RegExp(`^${scopedAlias}:${entity}\\(`).test(scoped))
    || body.query !== query([common, scoped].filter(Boolean))) fail();
  const roots = (text) => [...text.matchAll(new RegExp(`\\b([A-Za-z_][\\w]*):${entity}\\(`, 'g'))].map((m) => m[1]);
  const commonNames = roots(common), scopedNames = roots(scoped), names = [...commonNames, ...scopedNames];
  if (commonNames.some((n) => !/^common\d+$/.test(n)) || scopedNames.some((n) => !new RegExp(`^${scopedAlias}$`).test(n))
    || names.length > 128 || new Set(names).size !== names.length) fail();
  return { common, scoped, commonNames, names };
}

function checkResult(result, names) {
  const data = result?.data;
  if (!data || result.errors?.length || data._meta?.hasIndexingErrors !== false
    || !Number.isFinite(data._meta?.block?.timestamp) || data._meta.block.timestamp <= 0
    || Object.keys(data).length !== names.length + 1 || names.some((name) => !Array.isArray(data[name])))
    throw new GraphError('SUBGRAPH_QUERY_FAILED');
  return data;
}

/** Cache identity/depth hints only; actual amounts and on-chain depth stay in quote contracts. */
export function createGraphPools({ read = readGraph, now = Date.now, ttlMs = 5000 } = {}) {
  const cache = createSharedCache({ now, ttlMs });
  return async (id, authorization, raw, signal, enabled) => {
    if (typeof id !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{40,64}$/.test(id)) throw new GraphError('SUBGRAPH_UNAVAILABLE', 503);
    let body;try { body = JSON.parse(raw); } catch { throw new GraphError('INVALID_JSON', 400); }
    const plan = enabled ? planOf(body) : undefined;
    // Only explicit read queries are shareable. Keep original bytes (including variables)
    // in the identity digest so JSON number parsing cannot merge distinct requests.
    const readOnly = typeof body?.query === 'string'
      && /^(?:\s|#[^\r\n]*(?:\r?\n|$))*(?:\{|query\b)/.test(body.query)
      && !/\b(?:mutation|subscription)\b/.test(body.query);
    if (!readOnly) return read(id, authorization, raw, signal);
    const fullKey = `full:${id}:${Boolean(enabled)}:${createHash('sha256').update(raw).digest('hex')}`;
    return cache.run(fullKey, signal, async (upstreamSignal) => {
      if (!plan) {
        const value = await read(id, authorization, raw, upstreamSignal);
        return { value, cacheable: Boolean(value?.data && !value.errors?.length && !value.data._meta?.hasIndexingErrors) };
      }
      const commonKey = `common:${id}:${plan.common}`, shared = cache.get(commonKey);
      if (shared && !plan.scoped.length) return { value: { data: shared.value }, expiresAt: shared.expiresAt };
      const fields = (shared ? [plan.scoped] : [plan.common, plan.scoped]).filter(Boolean);
      const result = await read(id, authorization, JSON.stringify({ query: query(fields) }), upstreamSignal);
      const data = checkResult(result, shared ? plan.names.slice(plan.commonNames.length) : plan.names);
      if (shared) {
        // A merged response must not extend the life or indexing time of its cached part.
        const olderMeta = shared.value._meta.block.timestamp < data._meta.block.timestamp ? shared.value._meta : data._meta;
        return { value: { data: { ...shared.value, ...data, _meta: olderMeta } }, expiresAt: shared.expiresAt };
      }
      const expiresAt = now() + ttlMs;
      if (!upstreamSignal.aborted) {
        const common = Object.fromEntries(['_meta', ...plan.commonNames].map((name) => [name, data[name]]));
        cache.set(commonKey, common, expiresAt);
      }
      return { value: result, expiresAt };
    });
  };
}

export function createGraphHandler(options = {}) {
  const read = options.read ?? createGraphKeyReader({ store: options.store ?? createKeyStore(), read: readGraph });
  const run = createGraphPools({ ...options, read });let active = 0;
  return async (req, res, send) => {
    if (req.method !== 'POST') { send(405, { error: 'METHOD_NOT_ALLOWED' });return; }
    if (active >= 32) { send(503, { error: 'BUSY' }, 1);return; }
    const controller = new AbortController(), cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', cancel);active++;
    try {
      const chunks = [];let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;if (bytes > 65536) throw new GraphError('REQUEST_TOO_LARGE', 413);chunks.push(chunk);
      }
      const result = await run(req.headers['x-graph-id'], undefined,
        Buffer.concat(chunks).toString('utf8'), controller.signal, true);
      send(200, result);
    } catch (error) {
      const known = error instanceof GraphError;
      send(known ? error.status : 502, { errors: [{ message: known ? error.message : 'SUBGRAPH_UNAVAILABLE' }] }, known ? error.retryAfter : undefined);
    } finally { active--;res.removeListener('close', cancel); }
  };
}
