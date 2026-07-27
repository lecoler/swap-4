import type { ComponentChildren } from 'preact';
import { Button } from '../../../../../../shared/components/Button';

export function SwapActionButton(props: {
  children: ComponentChildren;
  disabled?: boolean;
  loading?: boolean;
  warning?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const label = typeof props.children === 'string' ? props.children : undefined;
  return (
    <Button
      className={`swap-cta${props.warning ? ' swap-cta-warning' : ''}${props.className ? ` ${props.className}` : ''}`}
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
