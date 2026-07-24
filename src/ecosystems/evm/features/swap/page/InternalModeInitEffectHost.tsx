import {
  useInternalModeInitEffect,
  type InternalModeInitEffectInput,
} from './use-internal-mode-init-effect';

export function InternalModeInitEffectHost(
  props: InternalModeInitEffectInput,
): null {
  useInternalModeInitEffect(props);
  return null;
}
