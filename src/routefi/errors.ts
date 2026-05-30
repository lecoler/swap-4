export class RouteFiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'RouteFiError';
  }
}

export function friendlyError(error: unknown): string {
  if (error instanceof RouteFiError) {
    if (error.status === 429) return '请求过快，请稍后再试。';
    if (error.code === 'NO_ROUTE') return '当前交易对暂时没有可用路由。';
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return '未知错误';
}
