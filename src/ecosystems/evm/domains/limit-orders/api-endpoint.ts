export const LIMIT_ORDER_ORIGIN = 'https://order.muskswap.club';

export function limitOrderApi(path: string, origin = import.meta.env.DEV ? '' : LIMIT_ORDER_ORIGIN) {
  return origin + '/api/v1' + path;
}
