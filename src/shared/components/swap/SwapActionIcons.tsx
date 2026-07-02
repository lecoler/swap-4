interface IconProps {
  className?: string;
}

export function ChartIcon(props: IconProps) {
  return (
    <svg class={props.className ?? 'swap-action-icon'} viewBox="0 0 24 24" aria-hidden="true" focusable="false" role="img">
      <path fill="currentColor" d="M4 19h16v2H2V5h2v14Zm3-2H5v-6h2v6Zm4 0H9V7h2v10Zm4 0h-2v-4h2v4Zm4 0h-2V9h2v8Z" />
    </svg>
  );
}

export function HistoryIcon(props: IconProps) {
  return <span class={props.className ?? 'history-action-icon'} aria-hidden="true" />;
}
