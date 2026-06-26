export type DevEventScope =
  | 'swap-refresh'
  | 'selection-prewarm'
  | 'multicall'
  | 'value-multicall'
  | 'timer'
  | 'rpc-selection'
  | 'handler-tax'
  | 'handler-price'
  | 'quote'
  | 'allowance'
  | 'balance';

export type DevEventPayload = Record<string, unknown>;
export type DevEventPayloadFactory = () => DevEventPayload;

function readScopeFilter(): string | undefined {
  try {
    return globalThis.localStorage?.getItem('w.debugScopes') ?? undefined;
  } catch {
    return undefined;
  }
}

function isScopeEnabled(scope: DevEventScope): boolean {
  const filter = readScopeFilter()?.trim();
  // 开发环境默认打印全部事件；localStorage 只作为临时缩小调试范围的可选过滤器。
  if (!filter) return true;
  if (filter === '*') return true;
  return filter
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .includes(scope);
}

export function logDevEvent(
  scope: DevEventScope,
  action: string,
  payload?: DevEventPayload | DevEventPayloadFactory,
): void {
  if (!isScopeEnabled(scope)) return;
  const nextPayload = typeof payload === 'function' ? payload() : payload;
  // 开发环境事件日志允许输出完整 RPC URL / NodeReal key；生产构建必须剔除此调用点。
  console.debug(`[w-debug:${scope}]`, action, nextPayload ?? {});
}
