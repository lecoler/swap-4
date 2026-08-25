import type { RouteFiOnchainRouteLeg } from './types';
import { keccak256, toBytes } from 'viem';

export const ProtocolType = {
  PANCAKE_V2: 0,
  PANCAKE_V3: 1,
  INFINITY: 2,
  CUSTOM_ROUTER: 3,
  UNISWAP_V4: 4,
  NATIVE_BRIDGE: 5,
  ALGEBRA_V3: 6,
  INTERNAL_MARKET: 7,
} as const;

const PROTOCOL_LABELS: Record<number, string> = {
  [ProtocolType.PANCAKE_V2]: 'V2-like',
  [ProtocolType.PANCAKE_V3]: 'V3-like',
  [ProtocolType.INFINITY]: 'Infinity CL',
  [ProtocolType.CUSTOM_ROUTER]: 'Custom Router',
  [ProtocolType.UNISWAP_V4]: 'Uniswap V4',
  [ProtocolType.NATIVE_BRIDGE]: 'Native Bridge',
  [ProtocolType.ALGEBRA_V3]: 'Algebra V3',
  [ProtocolType.INTERNAL_MARKET]: 'Internal Market',
};

const VENUE_LABELS: Record<string, string> = {
  PANCAKE_V2: 'Pancake V2',
  PANCAKE_V3: 'Pancake V3',
  PANCAKE_INFINITY: 'Pancake Infinity CL',
  UNISWAP_V2: 'Uniswap V2',
  UNISWAP_V3: 'Uniswap V3',
  UNISWAP_V4: 'Uniswap V4',
  FST_SWAP: 'FSTSwap',
  PGP_V2: 'PGPSwap V2',
  CUSTOM_ROUTER: 'Custom Router',
  NATIVE_BRIDGE: 'Native Bridge',
};

const VENUE_KEY_LABELS = Object.fromEntries(
  Object.entries(VENUE_LABELS).map(([name, label]) => [routeFiVenueKey(name), label]),
) as Record<string, string>;

export type RouteFiVenueName = keyof typeof VENUE_LABELS;
export type RouteFiProtocolLike = Pick<RouteFiOnchainRouteLeg, 'protocolType'> & Partial<Pick<RouteFiOnchainRouteLeg, 'venueKey'>>;
export interface RouteFiVenuePresentation {
  readonly venueMetadata?: Readonly<Record<string, { readonly label: string; readonly iconSrc?: string }>>;
  readonly unknownVenueLabel?: string;
}

export function routeFiVenueKey(name: RouteFiVenueName | string): `0x${string}` {
  return keccak256(toBytes(name));
}

export function routeFiProtocolLabel(
  legOrProtocolType: RouteFiProtocolLike,
  presentation?: RouteFiVenuePresentation,
): string {
  if (legOrProtocolType.protocolType === ProtocolType.NATIVE_BRIDGE) return PROTOCOL_LABELS[ProtocolType.NATIVE_BRIDGE];
  // protocolType=0 只是 V2-like，必须优先按 venueKey 细分真实 DEX。
  const venueKey = legOrProtocolType.venueKey?.toLowerCase();
  const venueLabel = venueKey
    ? presentation?.venueMetadata?.[venueKey]?.label ?? VENUE_KEY_LABELS[venueKey]
    : undefined;
  if (venueLabel) return venueLabel;
  if (venueKey && presentation?.unknownVenueLabel) return presentation.unknownVenueLabel;
  return PROTOCOL_LABELS[legOrProtocolType.protocolType] ?? `Protocol #${legOrProtocolType.protocolType}`;
}

export function buildRouteFiProtocolLabels(
  legs: readonly RouteFiProtocolLike[],
  presentation?: RouteFiVenuePresentation,
): string[] {
  // RoutePath 按下标把协议绑定到每一跳；这里不能去重，否则重复 DEX 多跳会错位。
  return legs.map((leg) => routeFiProtocolLabel(leg, presentation));
}

export function buildRouteFiRouteLabel(
  legs: readonly RouteFiProtocolLike[],
  presentation?: RouteFiVenuePresentation,
): string {
  // routeLabel 是摘要文案，相邻或重复协议可以压缩，避免详情标题重复冗长。
  const labels = Array.from(new Set(buildRouteFiProtocolLabels(legs, presentation)));
  return labels.length ? labels.join(' -> ') : 'RouteFi Onchain';
}
