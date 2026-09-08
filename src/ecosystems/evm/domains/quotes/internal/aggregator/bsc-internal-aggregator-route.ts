import { routeFiProtocolLabel } from '../../../routefi/onchain/protocol-label';
import type { BscInternalAggregatorIntent, BscInternalAggregatorRoute } from './bsc-internal-aggregator-types';

export function bscInternalAggregatorPlatformLabel(
  kind: BscInternalAggregatorIntent['kind'],
): string {
  if (kind === 'fourmeme') return 'FourMeme';
  if (kind === 'openfour') return 'OpenFour';
  if (kind === 'flap') return 'Flap';
  return 'Cheese';
}

export function buildBscInternalAggregatorProtocolLabels(
  route: BscInternalAggregatorRoute,
  intent: BscInternalAggregatorIntent,
): string[] {
  // RoutePath 按数组下标将 badge 绑定到每一跳；内盘与普通池必须逐腿投影，不能用一个聚合摘要占位。
  return route.legs.map((leg) => (
    leg.protocolType === 7
      ? bscInternalAggregatorPlatformLabel(intent.kind)
      : routeFiProtocolLabel(leg)
  ));
}
