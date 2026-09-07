import type { ComponentChildren } from 'preact';

export type TaxPillKind = 'buy' | 'sell' | 'transfer';

export function TaxPill(props: {
  kind: TaxPillKind;
  label: ComponentChildren;
  value: ComponentChildren;
}) {
  return (
    <span class={`tax-pill tax-pill-${props.kind}`}>
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </span>
  );
}
