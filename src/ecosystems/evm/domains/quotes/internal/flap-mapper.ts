import type { InternalPoolMatch } from './internal-pool-types';

export function buildFlapRouteLabel(match: InternalPoolMatch): string {
  return match.kind === 'flap' ? 'Flap' : 'Internal';
}
