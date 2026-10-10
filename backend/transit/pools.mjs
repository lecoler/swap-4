const ADDRESS = /^0x[0-9a-f]{40}$/i;
const POOL_ID = /^0x[0-9a-f]{64}$/i;
const ZERO = `0x${'0'.repeat(40)}`;
const PROBE_ACCOUNT = `0x${'0'.repeat(37)}456`;
const record = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const address = (value) => typeof value === 'string' && ADDRESS.test(value) ? value.toLowerCase() : undefined;
const uint = (value, max) => /^(0|[1-9]\d*)$/.test(String(value)) && Number.isSafeInteger(Number(value))
  && Number(value) <= max ? Number(value) : undefined;

export class TransitError extends Error {
  constructor(code, status = 502, retryAfter) { super(code); this.status = status; this.retryAfter = retryAfter; }
}

export function parseRequest(params) {
  const fields = ['chainId', 'tokenIn', 'tokenOut', 'decimalsIn', 'decimalsOut', 'amountIn'];
  if ([...params.keys()].some((key) => !fields.includes(key)) || fields.some((key) => params.getAll(key).length !== 1)) {
    throw new TransitError('INVALID_PARAMS', 400);
  }
  const request = { chainId: uint(params.get('chainId'), Number.MAX_SAFE_INTEGER),
    tokenIn: address(params.get('tokenIn')), tokenOut: address(params.get('tokenOut')),
    decimalsIn: uint(params.get('decimalsIn'), 255), decimalsOut: uint(params.get('decimalsOut'), 255), amountIn: params.get('amountIn') };
  if (!request.chainId || !request.tokenIn || !request.tokenOut || request.tokenIn === request.tokenOut
    || request.decimalsIn === undefined || request.decimalsOut === undefined || !/^[1-9]\d{0,77}$/.test(request.amountIn)
    || BigInt(request.amountIn) > (1n << 256n) - 1n) throw new TransitError('INVALID_PARAMS', 400);
  return request;
}

export function transitUrl(request) {
  const url = new URL('https://aggserver.transit.finance/v3/transit/swap');
  url.search = new URLSearchParams({ token0: request.tokenIn, token1: request.tokenOut,
    decimal0: String(request.decimalsIn), decimal1: String(request.decimalsOut), amountIn: request.amountIn,
    chainId: String(request.chainId), ns: 'ethereum', part: '5', impact: '500', amountOutMin: '0',
    to: PROBE_ACCOUNT, issuer: PROBE_ACCOUNT, channel: 'web' }).toString();
  return url;
}

/** Only pool identity metadata; never forward execution payloads, prices or hook_data. */
export function extractPools(body, request) {
  if (body?.result !== 0) throw new TransitError('TRANSIT_QUOTE_FAILED');
  const quote = record(body.data), simulation = record(quote.simulate?.data);
  if (address(quote.srcToken) !== request.tokenIn || address(quote.dstToken) !== request.tokenOut) {
    throw new TransitError('TRANSIT_PAIR_MISMATCH');
  }
  const data = record(simulation.data);
  if (simulation.code !== 0 || !Array.isArray(data.routes)) throw new TransitError('TRANSIT_METADATA_UNAVAILABLE');
  const sections = [data, ...data.routes];
  if (data.routes.length && !sections.some((section) => section?.pool_info_map && typeof section.pool_info_map === 'object')) {
    throw new TransitError('TRANSIT_METADATA_UNAVAILABLE');
  }
  const found = new Map(), rejected = new Set();
  let skipped = 0;
  // Transit duplicates identities at simulation and route level. Inspect both, then merge.
  for (const section of sections) {
    for (const [mapId, raw] of Object.entries(record(section?.pool_info_map))) {
      const pool = record(raw), protocol = ['V2', 'V3', 'V4'].indexOf(pool.pair_type);
      const token0 = address(pool.token0), token1 = address(pool.token1), factory = address(pool.factory_address);
      const id = typeof pool.pair_address === 'string' ? pool.pair_address.toLowerCase() : '';
      const canonical = `${factory}#${id}`;
      if (protocol < 0 || !token0 || !token1 || token0 >= token1 || !factory || factory === ZERO
        || !(protocol === 2 ? POOL_ID : ADDRESS).test(id) || id === ZERO
        || ![canonical, `${request.chainId}:${canonical}`, ...(protocol < 2 ? [id] : [])].includes(mapId.toLowerCase())) { skipped++; continue; }
      const result = { id, protocol, token0, token1, ...(protocol === 2 ? { manager: factory } : { factory }) };
      const getInfo = (name) => record(record(section[name])[mapId] ?? record(data[name])[`${request.chainId}:${canonical}`]);
      if (protocol === 1) {
        const info = getInfo('v3_pool_info_map'), fee = uint(info.fee, 1_000_000);
        if (fee !== undefined) result.fee = fee;
      }
      if (protocol === 2) {
        const info = getInfo('v4_pool_info_map'), fee = uint(info.fee, 0x800000);
        const tickSpacing = uint(info.tick_spacing, 32767), hooks = address(info.hooks);
        // Other V4-like protocols can use a different PoolKey layout; do not relabel them as Uniswap V4.
        if (info.parameters && info.parameters !== '0x') { skipped++; continue; }
        if (fee !== undefined && (fee <= 1_000_000 || fee === 0x800000) && tickSpacing > 0 && hooks) {
          result.key = { currency0: token0, currency1: token1, fee, tickSpacing, hooks };
        }
      }
      const identity = protocol === 2 ? `${factory}:${id}` : id;
      if (rejected.has(identity)) continue;
      const previous = found.get(identity);
      if (previous && Object.keys(result).some((key) => previous[key] !== undefined
        && JSON.stringify(previous[key]) !== JSON.stringify(result[key]))) {
        found.delete(identity); rejected.add(identity); skipped++; continue;
      }
      found.set(identity, { ...previous, ...result });
    }
  }
  const pools = [...found.values()];
  return { schemaVersion: 1, chainId: request.chainId, tokenIn: request.tokenIn, tokenOut: request.tokenOut,
    status: pools.length ? 'ready' : 'empty', coverage: 'partial', pools, skipped };
}
