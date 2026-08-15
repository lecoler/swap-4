import {
  useInternalModeInitEffect,
  type InternalModeInitEffectInput,
} from './use-internal-mode-init-effect';
import {
  useBscInternalAggregatorRouteDiscoveryEffect,
  type BscInternalAggregatorRouteDiscoveryEffectInput,
} from './use-bsc-internal-aggregator-route-discovery-effect';

interface InternalModeInitEffectHostProps extends InternalModeInitEffectInput {
  routeDiscovery: BscInternalAggregatorRouteDiscoveryEffectInput;
}

export function InternalModeInitEffectHost(
  props: InternalModeInitEffectHostProps,
): null {
  useInternalModeInitEffect(props);
  useBscInternalAggregatorRouteDiscoveryEffect(props.routeDiscovery);
  return null;
}
