import type { DynamicSlippageSnapshotView } from '../../../domains/quotes/dynamic-slippage';
import type { TradeSimulationOutcome, TradeSimulationResolution, TradeSimulationState } from '../../../domains/trading/simulation-state';
import type { TradeProtectionInput, TradeProtectionSession } from './protection';

type Resolution<Snapshot extends DynamicSlippageSnapshotView> = TradeSimulationResolution<Snapshot>
  | { status: 'waiting-allowance'; identity: string; };

interface ProtectionPolicy<Request extends { identity: string; }, Snapshot extends DynamicSlippageSnapshotView & { expiresAt: number; }> {
  request(input: TradeProtectionInput, previous: Request | undefined): Request | undefined;
  resolve(request: Request | undefined, state: TradeSimulationState<Snapshot>): Resolution<Snapshot>;
  resolutionKey(resolution: Resolution<Snapshot>): string;
  canMeasure?(request: Request): boolean;
  simulate(request: Request): Promise<TradeSimulationOutcome<Snapshot>>;
  stabilize?(previous: Snapshot | undefined, outcome: TradeSimulationOutcome<Snapshot>): TradeSimulationState<Snapshot>;
  retryMs: number;
}

/** Owns one mode's evidence. Protocol compatibility stays in its typed policy. */
export function createProtectionSession<Request extends { identity: string; }, Snapshot extends DynamicSlippageSnapshotView & { expiresAt: number; }>(
  policy: ProtectionPolicy<Request, Snapshot>,
): TradeProtectionSession {
  let state: TradeSimulationState<Snapshot> = { status: 'idle' };
  let request: Request | undefined;
  let resolution: Resolution<Snapshot> = { status: 'ineligible' };

  return {
    read(input) {
      request = policy.request(input, request);
      resolution = policy.resolve(request, state);
      const canMeasure = request && resolution.status === 'pending' && policy.canMeasure?.(request) !== false;
      return {
        resolution,
        resolutionKey: policy.resolutionKey(resolution),
        requestIdentity: request?.identity,
        refreshKey: canMeasure && request ? request.identity : '',
        wakeAt: state.status === 'ready'
          ? state.snapshot.expiresAt
          : state.status === 'blocked' || state.status === 'unavailable' ? state.retryAt : undefined,
      };
    },
    measure(onChange) {
      const current = request;
      if (!current || resolution.status !== 'pending' || policy.canMeasure?.(current) === false) return () => undefined;
      let active = true;
      const lastKnownGood = resolution.lastKnownGood;
      state = { status: 'simulating', identity: current.identity, startedAt: Date.now(), lastKnownGood };
      onChange();
      void policy.simulate(current).then((outcome) => {
        if (!active || request?.identity !== current.identity) return;
        const retained = outcome.status === 'unavailable' && lastKnownGood ? { ...outcome, lastKnownGood } : outcome;
        state = policy.stabilize?.(lastKnownGood, retained) ?? retained;
        onChange();
      }).catch(() => {
        if (!active || request?.identity !== current.identity) return;
        state = { status: 'unavailable', identity: current.identity, retryAt: Date.now() + policy.retryMs, lastKnownGood };
        onChange();
      });
      return () => { active = false; };
    },
  };
}
