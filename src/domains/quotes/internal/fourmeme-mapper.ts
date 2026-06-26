import type { InternalPoolMatch } from './internal-pool-types';

export function buildFourMemeRouteLabel(match: InternalPoolMatch): string {
  return match.kind === 'fourmeme' ? 'FourMeme' : 'Internal';
}
