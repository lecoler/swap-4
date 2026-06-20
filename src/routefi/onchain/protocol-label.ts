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
  // RoutePath 按下标把协议绑定到每一跳；这里不能去重，否则重复 DEX 多跳会错位。
  return legs.map((leg) => routeFiProtocolLabel(leg.protocolType));
}

export function buildRouteFiRouteLabel(legs: readonly Pick<RouteFiOnchainRouteLeg, 'protocolType'>[]): string {
  // routeLabel 是摘要文案，相邻或重复协议可以压缩，避免详情标题重复冗长。
  const labels = Array.from(new Set(buildRouteFiProtocolLabels(legs)));
  return labels.length ? labels.join(' -> ') : 'RouteFi Onchain';
}
