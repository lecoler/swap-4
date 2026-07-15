import { t } from '../i18n';

interface LoadingInlineProps {
  label?: string;
}

export function LoadingInline(props: LoadingInlineProps) {
  const label = props.label ?? t('Loading');
  return (
    <span class="loading-inline" role="status" aria-label={label}>
      <span class="loading-dot" aria-hidden="true" />
      <span class="loading-dot" aria-hidden="true" />
      <span class="loading-dot" aria-hidden="true" />
    </span>
  );
}
