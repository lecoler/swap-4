import { TransitError, parseRequest } from './pools.mjs';
import { readTransit } from './transport.mjs';
import { createSharedCache } from '../shared/cache.mjs';

const address = (value) => typeof value === 'string' && /^0x[0-9a-f]{40}$/i.test(value);
const uintText = (value) => typeof value === 'string' && /^(0|[1-9]\d{0,77})$/.test(value) && BigInt(value) < (1n << 256n);
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);

export function readQuote3(input, signal, options = {}) {
  return readTransit(input, signal, { ...options, tokenPocket: true });
}

// Route summaries only. This path deliberately never accesses simulate or execution data.
export function extractDexs(body, request, updatedAt = Date.now()) {
  if (body?.result !== 0) throw new TransitError('TRANSIT_QUOTE_FAILED');
  const data = body.data;
  if (!address(data?.srcToken) || !address(data?.dstToken)
    || data.srcToken.toLowerCase() !== request.tokenIn || data.dstToken.toLowerCase() !== request.tokenOut)
    throw new TransitError('TRANSIT_PAIR_MISMATCH');
  if (!Array.isArray(data.dexs)) throw new TransitError('TRANSIT_DEXS_UNAVAILABLE');
  const dexs = data.dexs.map((row) => {
    if (!object(row) || !uintText(row.amountIn) || !uintText(row.amountOut)
      || !Array.isArray(row.bestPath) || row.bestPath.length < 2 || !row.bestPath.every(address)
      || !Array.isArray(row.exchange) || !row.exchange.length
      || !row.exchange.every((name) => typeof name === 'string' && name.length > 0 && name.length <= 256)
      || !Number.isFinite(row.ratio) || row.ratio < 0 || row.ratio > 100
      || (row.partPrice !== undefined && (typeof row.partPrice !== 'string' || !/^\d+(?:\.\d+)?$/.test(row.partPrice))))
      throw new TransitError('TRANSIT_DEXS_INVALID');
    // Preserve route order, split ratios, address casing and integer strings from upstream.
    return { amountIn: row.amountIn, amountOut: row.amountOut, bestPath: row.bestPath,
      exchange: row.exchange, ...(row.partPrice === undefined ? {} : { partPrice: row.partPrice }), ratio: row.ratio };
  });
  return { chainId: request.chainId, updatedAt, dexs };
}

export function createQuote3Handler({ read = readQuote3, now = Date.now } = {}) {
  const cache = createSharedCache({ now, maxEntries: 32 });let active = 0;
  return async (req, res, send) => {
    if (req.method !== 'GET') { send(405, { error: 'METHOD_NOT_ALLOWED' });return; }
    let input;
    try {
      if (req.url.length > 2048) throw Error();
      input = parseRequest(new URL(req.url, 'http://localhost').searchParams);
    } catch { send(400, { error: 'INVALID_PARAMS' });return; }
    if (active >= 32) { send(429, { error: 'BUSY' }, 1);return; }
    const key = `aggserver.mytokenpocket.vip/v3/transit/swap:${JSON.stringify(input)}`;
    const controller = new AbortController(), cancel = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', cancel);active++;
    try {
      const result = await cache.run(key, controller.signal, async (signal) => {
        const { body } = await read(input, signal);
        const value = extractDexs(body, input, now());
        return { value, cacheable: value.dexs.length > 0 };
      });
      send(200, result);
    } catch (error) {
      const known = error instanceof TransitError;
      send(known ? error.status : 502, { error: known ? error.message : 'TRANSIT_UNAVAILABLE' }, known ? error.retryAfter : undefined);
    } finally { active--;res.removeListener('close', cancel); }
  };
}
