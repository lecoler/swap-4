interface NetworkWarningIconProps {
  className?: string;
}

export function NetworkWarningIcon(props: NetworkWarningIconProps) {
  return (
    <svg
      class={props.className}
      viewBox="0 0 24 24"
      width="24"
      height="24"
      aria-hidden="true"
      style={{ color: 'var(--warn)' }}
    >
      <path
        data-shape="triangle"
        d="M12 3 22 21H2L12 3Zm0 5v6m0 3.5v.1"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}
