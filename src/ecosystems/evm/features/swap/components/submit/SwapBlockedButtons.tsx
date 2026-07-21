import { SwapActionButton } from './SwapActionButton';

export function BlockedSwapButton(props: { label: string; warning?: boolean }) {
  return <SwapActionButton disabled warning={props.warning}>{props.label}</SwapActionButton>;
}
