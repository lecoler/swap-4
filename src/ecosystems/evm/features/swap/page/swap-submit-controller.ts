import type { UseSwapSubmitInput } from './swap-submit-runtime';
import type { SubmitAttemptPhase } from '../tx/swap-submit-attempt';
import type { SwapStatus } from '../tx/swap-status';

function submitAttemptPhaseFromStatus(status: SwapStatus): SubmitAttemptPhase | undefined {
  switch (status) {
    case 'approving': return 'approving';
    case 'approvalPending': return 'approvalPending';
    case 'batchSubmitting': return 'batchSubmitting';
    case 'swapSubmitting': return 'swapSubmitting';
    case 'error': return 'failed';
    default: return undefined;
  }
}

interface SubmitControllerSession {
  sessionId: number;
  deadline: number;
  transition: (sessionId: number, phase: Exclude<SubmitAttemptPhase, 'idle'>) => void;
  complete: (sessionId: number) => void;
}

export async function runSwapSubmitController(
  getCurrent: () => UseSwapSubmitInput,
  session: SubmitControllerSession,
): Promise<void> {
  if (!getCurrent().wallet) {
    const runtime = await import('./swap-submit-runtime');
    await runtime.runSwapSubmit(getCurrent());
    session.complete(session.sessionId);
    return;
  }
  const currentQuoteResult = getCurrent().quoteResult;
  const routeFiSubmit = currentQuoteResult
    ? currentQuoteResult.sourceId === 'routefi'
    : getCurrent().activeSwapMode === 'routefi';
  let taxCoordinator: typeof import('./swap-handler-tax-submit') | undefined;
  if (
    routeFiSubmit &&
    getCurrent().taxKey !== undefined
  ) {
    taxCoordinator = await import('./swap-handler-tax-submit');
    if (!await taxCoordinator.prepareHandlerTaxSubmit(getCurrent, session.deadline)) {
      session.transition(session.sessionId, 'failed');
      return;
    }
  } else if (routeFiSubmit) {
    const readiness = await import('./swap-routefi-submit-readiness');
    if (!await readiness.prepareRouteFiQuoteSubmit(getCurrent, session.deadline)) {
      session.transition(session.sessionId, 'failed');
      return;
    }
  }
  const readiness = await import('./swap-submit-readiness');
  if (!await readiness.waitForExistingSubmitReadiness(getCurrent, session.deadline)) {
    session.transition(session.sessionId, 'failed');
    return;
  }
  const runtime = await import('./swap-submit-runtime');
  let lastRuntimeStatus = getCurrent().status;
  let approvalFlow = lastRuntimeStatus === 'approveReady';
  const originalSetStatus = getCurrent().setStatus;
  const setStatus: UseSwapSubmitInput['setStatus'] = (next) => {
    const resolved = typeof next === 'function' ? next(lastRuntimeStatus) : next;
    lastRuntimeStatus = resolved;
    if (resolved === 'approving' || resolved === 'approvalPending') approvalFlow = true;
    originalSetStatus(next);
    const phase = submitAttemptPhaseFromStatus(resolved);
    if (phase && phase !== 'idle') session.transition(session.sessionId, phase);
  };
  session.transition(session.sessionId, 'buildingTransaction');
  const currentRuntimeInput = { ...getCurrent(), setStatus };
  const runtimeInput: UseSwapSubmitInput = routeFiSubmit
    ? {
        ...currentRuntimeInput,
        recoverHandlerTaxAfterGasFailure: async () => {
          taxCoordinator ??= await import('./swap-handler-tax-submit');
          return taxCoordinator.recoverHandlerTaxAfterGasFailure(getCurrent);
        },
      }
    : currentRuntimeInput;
  const outcome = await runtime.runSwapSubmit(runtimeInput);
  if (outcome === 'user-rejected') {
    session.complete(session.sessionId);
    return;
  }
  if (outcome === 'tax-retry') {
    taxCoordinator ??= await import('./swap-handler-tax-submit');
    const expectedContextKey = taxCoordinator.handlerTaxSubmitContextKey(getCurrent());
    if (await taxCoordinator.refreshAndWaitForExecutableHandlerTaxQuote(getCurrent, expectedContextKey)) {
      const retryOutcome = await runtime.runSwapSubmit({ ...getCurrent(), setStatus });
      if (retryOutcome === 'user-rejected') {
        session.complete(session.sessionId);
        return;
      }
    } else {
      session.transition(session.sessionId, 'failed');
      return;
    }
  }

  if (routeFiSubmit && lastRuntimeStatus === 'previewLoading') {
    session.transition(session.sessionId, 'waitingDependencies');
    const readiness = await import('./swap-routefi-submit-readiness');
    const refreshDeadline = Date.now() + readiness.ROUTEFI_SUBMIT_WAIT_MS;
    const refreshed = approvalFlow
      ? await readiness.preparePostApprovalRouteFiSubmit(getCurrent, refreshDeadline)
      : await readiness.prepareRouteFiQuoteSubmit(getCurrent, refreshDeadline);
    if (refreshed) {
      if (!approvalFlow) {
        session.transition(session.sessionId, 'buildingTransaction');
        lastRuntimeStatus = getCurrent().status;
        await runtime.runSwapSubmit({
          ...getCurrent(),
          setStatus,
          recoverHandlerTaxAfterGasFailure: async () => {
            taxCoordinator ??= await import('./swap-handler-tax-submit');
            return taxCoordinator.recoverHandlerTaxAfterGasFailure(getCurrent);
          },
        });
      } else {
        setStatus(getCurrent().finalQuote?.needApprove ? 'approveReady' : 'readyToSwap');
      }
    } else {
      session.transition(session.sessionId, 'failed');
      return;
    }
  }

  if (!routeFiSubmit && approvalFlow && lastRuntimeStatus === 'previewLoading') {
    session.transition(session.sessionId, 'waitingDependencies');
    const readiness = await import('./swap-submit-readiness');
    const refreshed = await readiness.preparePostApprovalSwapSubmit(
      getCurrent,
      currentQuoteResult?.sourceId,
      Date.now() + readiness.POST_APPROVAL_SUBMIT_WAIT_MS,
    );
    if (!refreshed) {
      session.transition(session.sessionId, 'failed');
      return;
    }
    setStatus(getCurrent().finalQuote?.needApprove ? 'approveReady' : 'readyToSwap');
  }

  if (
    lastRuntimeStatus === 'idle'
    || lastRuntimeStatus === 'previewReady'
    || lastRuntimeStatus === 'approveReady'
    || lastRuntimeStatus === 'readyToSwap'
  ) {
    session.complete(session.sessionId);
  } else if (lastRuntimeStatus === 'error') {
    session.transition(session.sessionId, 'failed');
  }
}
