interface LoadingInlineProps {
  label?: string;
}

export function LoadingInline(props: LoadingInlineProps) {
  return <span class="loading-inline" role="status" aria-label={props.label ?? '加载中'} />;
}
