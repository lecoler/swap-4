import { useEffect, useRef, useState } from 'preact/hooks';
import type { DynamicSlippageSnapshotView } from '../../../domains/quotes/dynamic-slippage';
import type { TradeSimulationOutcome, TradeSimulationState } from '../../../domains/trading/simulation-state';

/** 仅管理只读任务的生命周期。执行口径、请求身份与证据兼容性由引擎提供。 */
export function useTradeSimulation<Request extends { identity: string }, Snapshot extends DynamicSlippageSnapshotView>(input: {
  identity: string;
  request?: Request;
  lastKnownGood?: Snapshot;
  retryMs: number;
  simulate: (request: Request) => Promise<TradeSimulationOutcome<Snapshot>>;
  stabilize?: (previous: Snapshot | undefined, outcome: TradeSimulationOutcome<Snapshot>) => TradeSimulationState<Snapshot>;
  onState: (state: TradeSimulationState<Snapshot>) => void;
}) {
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    const current = latest.current;
    if (!current.identity || !current.request) return;
    let active = true;
    const { request, lastKnownGood } = current;
    current.onState({ status: 'simulating', identity: request.identity, startedAt: Date.now(), lastKnownGood });
    void current.simulate(request).then((outcome) => {
      if (!active || latest.current.identity !== current.identity) return;
      const retained = outcome.status === 'unavailable' && lastKnownGood ? { ...outcome, lastKnownGood } : outcome;
      current.onState(current.stabilize?.(lastKnownGood, retained) ?? retained);
    }).catch(() => {
      if (!active || latest.current.identity !== current.identity) return;
      current.onState({ status: 'unavailable', identity: request.identity,
        retryAt: Date.now() + current.retryMs, lastKnownGood });
    });
    return () => { active = false; };
  }, [input.identity]);
}

export function useTradeSimulationExpiry(state: {
  status: string;
  snapshot?: { expiresAt: number };
  retryAt?: number;
}): number {
  const [revision, setRevision] = useState(0);
  const deadline = state.status === 'ready' ? state.snapshot?.expiresAt
    : state.status === 'unavailable' || state.status === 'blocked' ? state.retryAt : undefined;
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setTimeout(() => setRevision((value) => value + 1), Math.max(0, deadline - Date.now() + 1));
    return () => window.clearTimeout(timer);
  }, [deadline]);
  return revision;
}
