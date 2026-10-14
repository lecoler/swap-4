import type { Address } from 'viem';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import type { ExecutionPlan, RouteGraph } from './types';

export const ROUTE_POLICY_REVISION = 'common-endpoint-v1';
type Scope = Pick<RouteGraph, 'tokenIn' | 'tokenOut' | 'wrappedNative' | 'commonTokens'> & {
  first: Pick<RouteGraph['first'], 'enabled' | 'tokenIn' | 'tokenOut'>;
  last: Pick<RouteGraph['last'], 'enabled' | 'tokenIn' | 'tokenOut'>;
};

/** One common endpoint: A -> P -> C -> U (or reverse), including shorter paths.
 * Fixed boundary swaps are checked separately; wraps do not add currency nodes. */
export function matchesCommonRoutePrefix(tokens: readonly Address[], scope: Scope, reverse = false): boolean {
  if (!scope.commonTokens) return true;
  const normal = (a: Address) => (a.toLowerCase() === ZERO_ADDRESS ? scope.wrappedNative : a).toLowerCase();
  const first = reverse ? scope.last : scope.first, last = reverse ? scope.first : scope.last;
  const input = reverse ? scope.tokenOut : scope.tokenIn, output = reverse ? scope.tokenIn : scope.tokenOut;
  const start = normal(first.enabled ? reverse ? first.tokenIn : first.tokenOut : input);
  const goal = normal(last.enabled ? reverse ? last.tokenOut : last.tokenIn : output);
  let path = tokens.map(normal).filter((a, i, all) => !i || a !== all[i - 1]);
  if (first.enabled) {
    if (path.length < 2) return true;
    path = path.slice(1);
  }
  if (last.enabled && path.length > 1 && path[path.length - 1] === normal(output)) path = path.slice(0, -1);
  const common = new Set(scope.commonTokens.map(normal));
  if (scope.wrappedNative.toLowerCase() !== ZERO_ADDRESS) common.add(normal(scope.wrappedNative));
  const commonIn = common.has(start), commonOut = common.has(goal);
  if (!commonIn && !commonOut) return true;
  if (commonIn && commonOut) return path.every((token) => common.has(token));
  const complete = path[path.length - 1] === goal;
  // At most three ordinary swaps; an unfinished third swap cannot grow a fourth.
  if (path.length > 4 || path.length === 4 && !complete) return false;
  if (commonOut) return path.slice(2).every((token) => common.has(token));
  // From a common input, a non-common intermediate may only be the output's neighbour.
  return path.slice(1).every((token, i) => common.has(token) || token === goal ||
    (complete ? i + 1 === path.length - 2 : i + 1 === path.length - 1));
}

export function matchesCommonRoutePlan(plan: ExecutionPlan, scope: Scope): boolean {
  const tokens = plan.segments.flatMap(({ segment }, i) => i ? segment.params.tokens.slice(1) : [...segment.params.tokens]);
  return matchesCommonRoutePrefix(tokens, scope);
}
