import type { AppRoute } from '../../app/routes';
import { t } from '../i18n';

export function RouteNavContent(props: { route: AppRoute }) {
  const label = props.route.id === 'swap'
    ? t('Swap')
    : props.route.id === 'liquidity'
      ? t('Liquidity')
      : t('Transaction records');
  return (
    <>
      <span class={`route-nav-icon route-nav-icon-${props.route.icon}`} aria-hidden="true" />
      <span>{label}</span>
    </>
  );
}
