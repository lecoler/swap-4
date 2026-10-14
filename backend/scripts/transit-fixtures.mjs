// Synthetic identity fixtures only; never executable transaction data.
export const addr = (n) => `0x${n.toString(16).padStart(40, '0')}`;
export const request = { chainId: 4663, tokenIn: addr(1), tokenOut: addr(2), decimalsIn: 6, decimalsOut: 18, amountIn: '1000000' };
export const query = (overrides = {}) => new URLSearchParams({ ...request, ...overrides });
export function dexQuote(input = request) {
  return { result: 0, data: { srcToken: input.tokenIn, dstToken: input.tokenOut,
    dexs: [{ amountIn: input.amountIn, amountOut: '46412773951608206782518',
      bestPath: [input.tokenIn, input.tokenOut], exchange: ['LiquidMesh'], partPrice: '0', ratio: 100 }],
    simulate: {}, data: 'DO_NOT_EXPOSE', approveContract: addr(99) } };
}
export function quote(input = request, type = 'V4') {
  const factory = addr(50), id = type === 'V4' ? `0x${'ab'.repeat(32)}` : addr(100);
  const [token0, token1] = [input.tokenIn, input.tokenOut].sort();
  const identity = `${factory}#${id}`;
  const pool = { token0, token1, pair_address: id, factory_address: factory, pair_type: type };
  const info = { fee: type === 'V4' ? 0x800000 : 500, tick_spacing: 10, hooks: addr(70), hook_data: 'DO_NOT_EXPOSE' };
  const routeId = type === 'V4' ? identity : id;
  const route = { pool_info_map: { [routeId]: pool }, v4_pool_info_map: type === 'V4' ? { [routeId]: info } : {},
    v3_pool_info_map: type === 'V3' ? { [routeId]: info } : {}, fee_array: [1234], path_array: [input.tokenIn, input.tokenOut] };
  const data = { routes: [route], pool_info_map: { [`${input.chainId}:${identity}`]: pool },
    v4_pool_info_map: type === 'V4' ? { [`${input.chainId}:${identity}`]: info } : {},
    v3_pool_info_map: type === 'V3' ? { [`${input.chainId}:${identity}`]: info } : {} };
  return { result: 0, data: { srcToken: input.tokenIn, dstToken: input.tokenOut, data: 'DO_NOT_EXPOSE',
    approveContract: addr(99), totalAmountOut: 'DO_NOT_EXPOSE', simulate: { data: { code: 0, data } } } };
}
