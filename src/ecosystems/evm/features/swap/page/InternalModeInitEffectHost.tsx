import {
  useInternalModeInitEffect,
  type InternalModeInitEffectInput,
} from './use-internal-mode-init-effect';
import { useInternalDetails, type InternalDetailsState } from './use-internal-details';
import type { InternalModeInitState } from './swap-page-types';
export function InternalModeInitEffectHost(
  props: InternalModeInitEffectInput & {
    currentInitState?: InternalModeInitState;
    onDetails: (value: InternalDetailsState) => void;
  },
): null {
  useInternalModeInitEffect(props);
  useInternalDetails({
    chainId: props.chainId, state: props.currentInitState,
    tokenIn: props.tokenIn, tokenOut: props.tokenOut, onDetails: props.onDetails,
  });
  return null;
}
