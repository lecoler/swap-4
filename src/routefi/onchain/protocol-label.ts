import type { RouteFiOnchainRouteLeg } from './types';
import { keccak256, toBytes } from 'viem';

export const ProtocolType = {
  PANCAKE_V2: 0,
  PANCAKE_V3: 1,
  INFINITY: 2,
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

const VENUE_LABELS: Record<string, string> = {
  PANCAKE_V2: 'Pancake V2',
  PANCAKE_V3: 'Pancake V3',
  PANCAKE_INFINITY: 'Pancake Infinity CL',
  UNISWAP_V4: 'Uniswap V4',
  FST_SWAP: 'FSTSwap',
  CUSTOM_ROUTER: 'Custom Router',
};

const VENUE_KEY_LABELS = Object.fromEntries(
  Object.entries(VENUE_LABELS).map(([name, label]) => [routeFiVenueKey(name), label]),
) as Record<string, string>;

export type RouteFiVenueName = keyof typeof VENUE_LABELS;
export type RouteFiProtocolLike = Pick<RouteFiOnchainRouteLeg, 'protocolType'> & Partial<Pick<RouteFiOnchainRouteLeg, 'venueKey'>>;

export function routeFiVenueKey(name: RouteFiVenueName | string): `0x${string}` {
  return keccak256(toBytes(name));
}

export function routeFiProtocolLabel(legOrProtocolType: RouteFiProtocolLike | number): string {
  if (typeof legOrProtocolType === 'number') return PROTOCOL_LABELS[legOrProtocolType] ?? `Protocol #${legOrProtocolType}`;

  // protocolType=0 只是 V2-like，必须优先按 venueKey 细分真实 DEX。
  const venueLabel = legOrProtocolType.venueKey ? VENUE_KEY_LABELS[legOrProtocolType.venueKey.toLowerCase()] : undefined;
  if (venueLabel) return venueLabel;
  return PROTOCOL_LABELS[legOrProtocolType.protocolType] ?? `Protocol #${legOrProtocolType.protocolType}`;
}

export function buildRouteFiProtocolLabels(legs: readonly RouteFiProtocolLike[]): string[] {
  // RoutePath 按下标把协议绑定到每一跳；这里不能去重，否则重复 DEX 多跳会错位。
  return legs.map((leg) => routeFiProtocolLabel(leg));
}

export function buildRouteFiRouteLabel(legs: readonly RouteFiProtocolLike[]): string {
  // routeLabel 是摘要文案，相邻或重复协议可以压缩，避免详情标题重复冗长。
  const labels = Array.from(new Set(buildRouteFiProtocolLabels(legs)));
  return labels.length ? labels.join(' -> ') : 'RouteFi Onchain';
}
