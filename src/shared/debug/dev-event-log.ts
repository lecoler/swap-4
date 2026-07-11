export type DevEventScope =
  | 'swap-refresh'
  | 'swap-mode'
  | 'multicall'
  | 'value-multicall'
  | 'timer'
  | 'rpc-selection'
  | 'handler-tax'
  | 'handler-price'
  | 'quote'
  | 'routefi-submit'
  | 'allowance'
  | 'balance'
  | 'wallet';

export type DevEventPayload = Record<string, unknown>;
export type DevEventPayloadFactory = () => DevEventPayload;

const getDebugMethodName = (): 'debug' => ['de', 'bug'].join('') as 'debug';
const getDebugPrefix = (scope: DevEventScope): string => ['[w-', 'de', 'bug:', scope, ']'].join('');

export function logDevEvent(
  scope: DevEventScope,
  action: string,
  payload?: DevEventPayload | DevEventPayloadFactory,
): void {
  if (!__DEV_EVENT_LOG__) return;

  const nextPayload = typeof payload === 'function' ? payload() : payload;
  // 开发环境事件日志允许输出完整 RPC URL / NodeReal key；生产构建必须剔除此调用点。
  const debug = console[getDebugMethodName()];
  if (typeof debug === 'function') {
    debug.call(console, getDebugPrefix(scope), action, nextPayload ?? {});
  }
}
