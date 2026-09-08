import type { Ref } from 'preact';
import { BrandLoader } from '../components/BrandLoader';
import { t } from '../i18n';

export function TokenRankingLoading({ viewportRef }: { viewportRef?: Ref<HTMLElement> }) {
  return (
    <section ref={viewportRef} class="token-ranking-panel token-ranking-loading" aria-label={t('Musk lineup')} aria-busy="true">
      <h2>{t('Musk lineup')}</h2>
      <div class="token-ranking-loading-body">
        <BrandLoader size={64} ariaLabel={t('Loading token rankings')} />
      </div>
    </section>
  );
}
