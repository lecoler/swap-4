import https from 'node:https';

export const PROTOCOLS = 'v2,v3,infinityCl,infinityBin';
// Verified with this exact protocol set + type=full; not the UI's chain list.
export const CHAINS = Object.freeze([56, 8453, 4663]);
const ADDRESS = /^0x[\da-f]{40}$/i, ID = /^0x[\da-f]{64}$/i;
const ZERO = `0x${'0'.repeat(40)}`;
const agent = new https.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 4 });
export class PancakeError extends Error {
  constructor(code, status = 502, retryAfter) { super(code);this.status = status;this.retryAfter = retryAfter; }
}
const invalid = () => { throw new PancakeError('PANCAKE_INVALID_RESPONSE'); };
const object = (x) => x && typeof x === 'object' && !Array.isArray(x);
const address = (x) => typeof x === 'string' && ADDRESS.test(x) ? x.toLowerCase() : invalid();
const integer = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max ? x : invalid();
const amount = (x) => typeof x === 'string' && /^(0|[1-9]\d{0,77})$/.test(x)
  && BigInt(x) < (1n << 256n) ? x : invalid();
const token = (x) => object(x) ? { address: address(x.address), decimals: integer(x.decimals, 0, 255) } : invalid();

export function parsePancakeRequest(params) {
  const fields = ['chainId', 'addressA', 'addressB'];
  try {
    if ([...params.keys()].some((k) => !fields.includes(k)) || fields.some((k) => params.getAll(k).length !== 1)
      || !/^[1-9]\d{0,7}$/.test(params.get('chainId'))) throw Error();
    const chainId = Number(params.get('chainId'));
    const addressA = address(params.get('addressA')), addressB = address(params.get('addressB'));
    if (!CHAINS.includes(chainId) || addressA === addressB) throw Error();
    return { chainId, addressA, addressB };
  } catch { throw new PancakeError('INVALID_PARAMS', 400); }
}

export function pancakeUrl(request) {
  const url = new URL('https://pancakeswap.finance/api/pools/candidates');
  url.search = new URLSearchParams({ chainId: String(request.chainId), addressA: request.addressA,
    addressB: request.addressB, protocol: PROTOCOLS, type: 'full' }).toString();
  return url;
}

function reserve(value, currency) {
  const other = token(value?.currency);
  if (other.address !== currency.address || other.decimals !== currency.decimals) invalid();
  return amount(value.value);
}

export function normalizePancakePool(row, chainId) {
  if (!object(row) || ![0, 1, 3, 4].includes(row.type)) invalid();
  if (row.chainId !== undefined && row.chainId !== chainId) invalid();
  const protocol = { 0: 'v2', 1: 'v3', 3: 'infinityCl', 4: 'infinityBin' }[row.type];
  const token0 = token(row.type === 0 ? row.reserve0?.currency : row.type === 1 ? row.token0 : row.currency0);
  const token1 = token(row.type === 0 ? row.reserve1?.currency : row.type === 1 ? row.token1 : row.currency1);
  if (token0.address === token1.address) invalid();
  const pool = { protocol, token0, token1 };
  if (row.type < 2) {
    pool.address = address(row.address);if (pool.address === ZERO) invalid();
  } else {
    if (typeof row.id !== 'string' || !ID.test(row.id) || BigInt(row.id) === 0n) invalid();
    pool.id = row.id.toLowerCase();pool.poolManager = address(row.poolManager);
    if (pool.poolManager === ZERO) invalid();
    if (typeof row.dynamic !== 'boolean') invalid();
    pool.dynamic = row.dynamic;
    // Optional in official serialized pools; absence must not become a fabricated zero.
    if (row.hooks !== undefined) pool.hooks = address(row.hooks);
    if (row.hooksRegistrationBitmap !== undefined) {
      const bitmap = row.hooksRegistrationBitmap;
      if (!(typeof bitmap === 'string' && /^0x[\da-f]{1,4}$/i.test(bitmap))
        && !(Number.isInteger(bitmap) && bitmap >= 0 && bitmap <= 65535)) invalid();
      pool.hooksRegistrationBitmap = bitmap;
    }
    if (row.protocolFee !== undefined) pool.protocolFee = integer(row.protocolFee, 0, 0xffffff);
  }
  for (const n of [0, 1]) if (row.type === 0 || row[`reserve${n}`] !== undefined)
    pool[`reserve${n}`] = reserve(row[`reserve${n}`], n ? token1 : token0);
  if (row.type !== 0) pool.fee = integer(row.fee, 0, 0xffffff);
  if (row.type === 1 || row.type === 3) {
    pool.liquidity = amount(row.liquidity);pool.sqrtRatioX96 = amount(row.sqrtRatioX96);
    pool.tick = integer(row.tick, -887272, 887272);
    if (row.type === 3) pool.tickSpacing = integer(row.tickSpacing, 1, 32767);
  }
  if (row.type === 4) {
    pool.binStep = integer(row.binStep, 1, 65535);pool.activeId = integer(row.activeId, 0, 0xffffff);
    if (row.reserveOfBin !== undefined) {
      if (!object(row.reserveOfBin)) invalid();
      pool.reserveOfBin = {};
      for (const [id, value] of Object.entries(row.reserveOfBin)) {
        if (!/^(0|[1-9]\d{0,7})$/.test(id) || Number(id) > 0xffffff || !object(value)) invalid();
        pool.reserveOfBin[id] = { reserveX: amount(value.reserveX), reserveY: amount(value.reserveY) };
      }
    }
  }
  return pool;
}

export const pancakeIdentity = (p) => `${p.protocol}:${p.poolManager ?? ''}:${p.id ?? p.address}`;
export function extractPancakePools(body, request) {
  if (!object(body) || !Array.isArray(body.data) || body.error != null || body.errors != null) invalid();
  const updatedAt = integer(body.lastUpdated, 1, Number.MAX_SAFE_INTEGER);
  const found = new Map();
  for (const row of body.data) {
    // A new/out-of-scope protocol is schema drift, not an empty successful response.
    if (object(row) && Number.isInteger(row.type) && ![0, 1, 3, 4].includes(row.type))
      throw new PancakeError('PANCAKE_UNSUPPORTED_PROTOCOL');
    try {
      const pool = normalizePancakePool(row, request.chainId), key = pancakeIdentity(pool);
      if (!found.has(key)) found.set(key, pool);
    } catch (error) { if (!(error instanceof PancakeError)) throw error; }
  }
  if (body.data.length && !found.size) invalid();
  return { chainId: request.chainId, updatedAt, pools: [...found.values()] };
}

export function readPancake(request, signal, { transport = https.request, timeoutMs = 5000, maxBytes = 8 * 1024 * 1024, connectionAgent = agent,
  onHeaders = /** @type {((elapsed:number,status:number)=>void)|undefined} */ (undefined) } = {}) {
  return new Promise((resolve, reject) => {
    const started = performance.now(), chunks = [];let bytes = 0, response;
    const upstream = transport(pancakeUrl(request), { method: 'GET', agent: connectionAgent, family: 4, signal,
      headers: { accept: 'application/json', 'accept-encoding': 'identity', 'user-agent': 'MuskSwap-PoolMetadata/1' } }, (res) => {
      response = res;
      onHeaders?.(Math.round(performance.now()-started),res.statusCode);
      if (res.statusCode !== 200) {
        const retry = res.headers['retry-after'];
        const retryAfter = typeof retry === 'string' && (/^\d{1,8}$/.test(retry) || /^[A-Za-z]{3}, /.test(retry) && Number.isFinite(Date.parse(retry))) ? retry : undefined;
        upstream.destroy(new PancakeError('PANCAKE_HTTP_ERROR', res.statusCode >= 400 && res.statusCode <= 599 ? res.statusCode : 502,
          res.statusCode === 429 ? retryAfter : undefined));res.destroy();return;
      }
      res.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          const error = new PancakeError('PANCAKE_RESPONSE_TOO_LARGE');reject(error);upstream.destroy(error);res.destroy();return;
        }
        chunks.push(chunk);
      });
      res.on('error', () => reject(new PancakeError('PANCAKE_UNAVAILABLE')));
      res.on('end', () => {
        clearTimeout(timer);
        try { resolve({ body: JSON.parse(Buffer.concat(chunks).toString('utf8')), bytes, ms: performance.now() - started }); } catch { reject(new PancakeError('PANCAKE_INVALID_RESPONSE')); }
      });
    });
    const timer = setTimeout(() => {
      const error = new PancakeError('PANCAKE_TIMEOUT', 504);reject(error);upstream.destroy(error);response?.destroy();
    }, timeoutMs);
    upstream.on('error', (error) => {
      clearTimeout(timer);
      reject(error instanceof PancakeError ? error
        : new PancakeError(signal.aborted ? 'PANCAKE_CANCELLED' : 'PANCAKE_UNAVAILABLE', signal.aborted ? 499 : 502));
    });
    upstream.on('close', () => clearTimeout(timer));upstream.end();
  });
}

export function createPancakeHandler({ read = readPancake, now = Date.now, ttlMs = 5000, maxCacheBytes = 16 * 1024 * 1024 } = {}) {
  const cache = new Map(), pending = new Map();let bytes = 0, active = 0;
  const remove = (key) => { const old = cache.get(key);if (old) bytes -= old.bytes;cache.delete(key); };
  return async (req, res, send) => {
    if (req.method !== 'GET') { send(405, { error: 'METHOD_NOT_ALLOWED' });return; }
    let input;
    try {
      if (req.url.length > 2048) throw Error();
      input = parsePancakeRequest(new URL(req.url, 'http://localhost').searchParams);
    } catch { send(400, { error: 'INVALID_PARAMS' });return; }
    if (active >= 32) { send(429, { error: 'BUSY' }, 1);return; }
    const key = `${input.chainId}:${input.addressA}:${input.addressB}:${PROTOCOLS}`, at = now(), saved = cache.get(key);
    if (saved && at >= saved.at && at - saved.at < ttlMs) { send(200, saved.body);return; }
    remove(key);
    let job = pending.get(key);
    if (!job) {
      const controller = new AbortController();
      job = { controller, consumers: 0, settled: false };
      const owner = job;
      job.promise = Promise.resolve().then(() => read(input, controller.signal)).then(({ body }) => {
        const result = extractPancakePools(body, input);
        if (!controller.signal.aborted && result.pools.length) {
          const size = Buffer.byteLength(JSON.stringify(result));
          if (size <= maxCacheBytes) {
            remove(key);cache.set(key, { body: result, at: now(), bytes: size });bytes += size;
            while (cache.size > 32 || bytes > maxCacheBytes) remove(cache.keys().next().value);
          }
        }
        return result;
      }).finally(() => { owner.settled = true;if (pending.get(key) === owner) pending.delete(key); });
      pending.set(key, job);
    }
    active++;job.consumers++;
    let released = false;
    const release = () => {
      if (released) return;released = true;active--;job.consumers--;
      if (!job.consumers && !job.settled) {
        if (pending.get(key) === job) pending.delete(key);
        job.controller.abort();
      }
    };
    res.on('close', release);
    try { send(200, await job.promise); } catch (error) {
      send(error instanceof PancakeError ? error.status : 502,
        { error: error instanceof PancakeError ? error.message : 'PANCAKE_UNAVAILABLE' }, error instanceof PancakeError ? error.retryAfter : undefined);
    } finally { release();res.removeListener('close', release); }
  };
}
