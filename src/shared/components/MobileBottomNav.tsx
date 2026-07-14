import { routeHref } from '../../app/router';
import type { AppRoute } from '../../app/routes';
import { t } from '../i18n';
import { RouteNavContent } from './RouteNavContent';

interface MobileBottomNavProps {
  activeRoute: AppRoute;
  routes: AppRoute[];
  onNavigate: (route: AppRoute) => void;
}

export function MobileBottomNav(props: MobileBottomNavProps) {
  return (
    <nav class="mobile-bottom-nav" aria-label={t('Main navigation')}>
      {props.routes.map((route) => (
        <a
          class={`mobile-bottom-nav-item${props.activeRoute.id === route.id ? ' active' : ''}`}
          href={routeHref(route.path)}
          aria-current={props.activeRoute.id === route.id ? 'page' : undefined}
          key={route.id}
          onClick={(event) => {
            event.preventDefault();
            props.onNavigate(route);
          }}
        >
          <RouteNavContent route={route} />
        </a>
      ))}
    </nav>
  );
}
