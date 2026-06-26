import { t } from '../shared/i18n';

interface LoadingInlineProps {
  label?: string;
}

export function LoadingInline(props: LoadingInlineProps) {
  return <span class="loading-inline" role="status" aria-label={props.label ?? t('common.loading')} />;
}
