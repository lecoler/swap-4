import { t } from '../i18n';
import { BrandLoader } from './BrandLoader';
import { Button } from './Button';
import { ErrorBanner } from './ErrorBanner';

export function LazyContentFallback(props: { failed: boolean; onRetry: () => void; }) {
  return props.failed ? (
    <div class="w-stack">
      <ErrorBanner message={t('Content failed to load. Please retry.')} />
      <Button onClick={props.onRetry}>{t('Retry')}</Button>
    </div>
  ) : <BrandLoader size={64} ariaLabel={t('Loading')} />;
}
