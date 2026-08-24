import { SwapActionButton } from './SwapActionButton';

export function BlockedSwapButton(props: { label: string; warning?: boolean; loading?: boolean }) {
  return (
    <SwapActionButton disabled warning={props.warning} loading={props.loading}>
      {props.label}
    </SwapActionButton>
  );
}
