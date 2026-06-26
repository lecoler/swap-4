export type DevEventScope =
  | 'swap-refresh'
  | 'selection-prewarm'
  | 'swap-mode'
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

export function logDevEvent(
  scope: DevEventScope,
  action: string,
  payload?: DevEventPayload | DevEventPayloadFactory,
): void {
  const nextPayload = typeof payload === 'function' ? payload() : payload;
  // 开发环境事件日志允许输出完整 RPC URL / NodeReal key；生产构建必须剔除此调用点。
  console.debug(`[w-debug:${scope}]`, action, nextPayload ?? {});
}
