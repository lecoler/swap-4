import { SwapActionButton } from './SwapActionButton';

export function SubmitIntentButton(props: { label: string; warning?: boolean; onClick: () => void }) {
  return <SwapActionButton warning={props.warning} onClick={props.onClick}>{props.label}</SwapActionButton>;
}

export function PreparingSwapButton(props: { label: string }) {
  return <SwapActionButton loading>{props.label}</SwapActionButton>;
}

export function ApproveButton(props: { label: string; onClick: () => void }) {
  return <SwapActionButton onClick={props.onClick}>{props.label}</SwapActionButton>;
}

export function ConfirmSwapButton(props: { label: string; warning?: boolean; onClick: () => void }) {
  return <SwapActionButton warning={props.warning} onClick={props.onClick}>{props.label}</SwapActionButton>;
}

export function TransactionLoadingButton(props: { label: string }) {
  return <SwapActionButton loading>{props.label}</SwapActionButton>;
}
