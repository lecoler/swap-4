import type { ComponentChildren } from 'preact';
import { Button } from '../../../../../../shared/components/Button';

export function SwapActionButton(props: {
  children: ComponentChildren;
  disabled?: boolean;
  loading?: boolean;
  warning?: boolean;
  danger?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const label = typeof props.children === 'string' ? props.children : undefined;
  const riskClass = props.danger
    ? ' swap-cta-danger'
    : props.warning
      ? ' swap-cta-warning'
      : '';
  return (
    <Button
      className={`swap-cta${riskClass}${props.className ? ` ${props.className}` : ''}`}
      variant="primary"
      size="lg"
      block
      ariaLabel={label}
      disabled={props.disabled}
      loading={props.loading}
      onClick={props.onClick}
    >
      {props.children}
    </Button>
  );
}
