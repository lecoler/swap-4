interface LoadingInlineProps {
  label?: string;
}

export function LoadingInline(props: LoadingInlineProps) {
  return (
    <span class="loading-inline" role={props.label ? 'status' : undefined} aria-label={props.label}>
      <span class="loading-dot" aria-hidden="true" />
      <span class="loading-dot" aria-hidden="true" />
      <span class="loading-dot" aria-hidden="true" />
    </span>
  );
}
