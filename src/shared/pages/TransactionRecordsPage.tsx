import { t } from '../i18n';

export function TransactionRecordsPage(props: { chainId: number }) {
  return (
    <section
      class="transaction-records-placeholder"
      role="region"
      aria-label={t('Transaction records')}
      data-chain-id={props.chainId}
    >
      <h1>{t('Transaction records')}</h1>
      <p>{t('Transaction records are coming soon.')}</p>
    </section>
  );
}
