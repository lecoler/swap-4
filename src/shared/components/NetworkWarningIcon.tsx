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
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 6.8v7.1" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2.2" />
      <circle cx="12" cy="17.2" r="1.15" fill="currentColor" />
    </svg>
  );
}
