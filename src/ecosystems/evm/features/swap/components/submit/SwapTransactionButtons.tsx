import { SwapActionButton } from './SwapActionButton';

export function SubmitIntentButton(props: {
  label: string;
  warning?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <SwapActionButton warning={props.warning} danger={props.danger} onClick={props.onClick}>
      {props.label}
    </SwapActionButton>
  );
}

export function PreparingSwapButton(props: { label: string }) {
  return <SwapActionButton loading>{props.label}</SwapActionButton>;
}

export function TransactionLoadingButton(props: { label: string }) {
  return <SwapActionButton loading>{props.label}</SwapActionButton>;
}
