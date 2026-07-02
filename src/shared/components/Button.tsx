import type { ComponentChildren, JSX } from 'preact';
import { LoadingInline } from './LoadingInline';

export interface ButtonProps {
  children: ComponentChildren;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  type?: 'button' | 'submit' | 'reset';
  ariaLabel?: string;
  onClick?: JSX.MouseEventHandler<HTMLButtonElement>;
}

export function Button(props: ButtonProps) {
  const variant = props.variant ?? 'secondary';
  const size = props.size ?? 'md';
  const classes = [
    'button',
    variant,
    'app-button',
    `app-button-${variant}`,
    `app-button-${size}`,
    props.block ? 'app-button-block' : '',
    props.loading ? 'app-button-loading' : '',
    props.className,
  ].filter(Boolean).join(' ');

  return (
    <button
      class={classes}
      type={props.type ?? 'button'}
      aria-label={props.ariaLabel}
      aria-busy={props.loading ? 'true' : undefined}
      disabled={props.disabled || props.loading}
      onClick={props.onClick}
    >
      {props.loading ? <LoadingInline label={typeof props.children === 'string' ? props.children : undefined} /> : null}
      <span class="app-button-content w-truncate">{props.children}</span>
    </button>
  );
}
