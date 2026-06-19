import type { RouteFiOnchainRouteLeg } from './types';

export const ProtocolType = {
  PANCAKE_V2: 0,
  PANCAKE_V3: 1,
  PANCAKE_V4: 2,
  CUSTOM_ROUTER: 3,
  UNISWAP_V4: 4,
} as const;

const PROTOCOL_LABELS: Record<number, string> = {
  [ProtocolType.PANCAKE_V2]: 'PancakeSwap V2',
  [ProtocolType.PANCAKE_V3]: 'PancakeSwap V3',
  [ProtocolType.PANCAKE_V4]: 'PancakeSwap V4',
  [ProtocolType.CUSTOM_ROUTER]: 'Custom Router',
  [ProtocolType.UNISWAP_V4]: 'Uniswap V4',
};

export function routeFiProtocolLabel(protocolType: number): string {
  return PROTOCOL_LABELS[protocolType] ?? `Protocol #${protocolType}`;
}

export function buildRouteFiProtocolLabels(legs: readonly Pick<RouteFiOnchainRouteLeg, 'protocolType'>[]): string[] {
  const labels = legs.map((leg) => routeFiProtocolLabel(leg.protocolType));
  // 多跳里相邻协议可能相同，详情页只需要展示协议栈摘要，保持顺序并去重。
  return Array.from(new Set(labels));
}

export function buildRouteFiRouteLabel(legs: readonly Pick<RouteFiOnchainRouteLeg, 'protocolType'>[]): string {
  const labels = buildRouteFiProtocolLabels(legs);
  return labels.length ? labels.join(' -> ') : 'RouteFi Onchain';
}
