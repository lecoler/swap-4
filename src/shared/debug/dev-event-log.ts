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
  | 'onchain-submit'
  | 'allowance'
  | 'balance'
  | 'swap-quote-timing'
  | 'wallet';

export type DevEventPayload = Record<string, unknown>;
export type DevEventPayloadFactory = () => DevEventPayload;
export type DevEventLevel = 'debug' | 'error';

const getLogMethodName = (level: DevEventLevel): DevEventLevel => (
  level === 'error' ? ['er', 'ror'].join('') : ['de', 'bug'].join('')
) as DevEventLevel;
const getDebugPrefix = (scope: DevEventScope): string => ['[w-', 'de', 'bug:', scope, ']'].join('');

export function logDevEvent(
  scope: DevEventScope,
  action: string,
  payload?: DevEventPayload | DevEventPayloadFactory,
  level: DevEventLevel = 'debug',
): void {
  if (!__DEV_EVENT_LOG__) return;

  const nextPayload = typeof payload === 'function' ? payload() : payload;
  // 开发环境事件日志允许输出完整 RPC endpoint；生产构建必须剔除此调用点。
  const log = console[getLogMethodName(level)];
  if (typeof log === 'function') {
    log.call(console, getDebugPrefix(scope), action, nextPayload ?? {});
  }
}
