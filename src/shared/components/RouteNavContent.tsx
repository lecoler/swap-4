import type { AppRoute } from '../../app/routes';
import { t } from '../i18n';

export function RouteNavContent(props: { route: AppRoute }) {
  return (
    <>
      <span class={`route-nav-icon route-nav-icon-${props.route.icon}`} aria-hidden="true" />
      <span>{t(props.route.labelKey)}</span>
    </>
  );
}
