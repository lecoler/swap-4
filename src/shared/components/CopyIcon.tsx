interface CopyIconProps {
  className?: string;
}

export function CopyIcon(props: CopyIconProps) {
  return (
    <svg
      class={props.className ?? 'copy-icon'}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      role="img"
    >
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M8 7h9v12H8zM5 16V4h9"
      />
    </svg>
  );
}
