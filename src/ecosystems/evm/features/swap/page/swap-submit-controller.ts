import { isOnchainTradeQuote } from '../../../domains/quotes/quote-source';
import { getSwapQuoteRegistry } from '../modes/quote-registry';
import { isStandardOnchainSwapMode } from '../orchestration/local-selection';
import type { SwapStatus } from '../tx/swap-status';
import type { SubmitAttemptPhase } from '../tx/swap-submit-attempt';
import { SwapSubmitContextChanged, guardSwapSubmitContext } from './swap-submit-context';
import type { UseSwapSubmitInput } from './swap-submit-runtime';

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
  const onchainSubmit = (currentQuoteResult
    ? isOnchainTradeQuote(currentQuoteResult)
    : isStandardOnchainSwapMode(getCurrent().activeSwapMode));
  if (onchainSubmit) {
    const source = currentQuoteResult ? await getSwapQuoteRegistry().get(currentQuoteResult.sourceId) : undefined;
    const mode = await source?.loadMode?.();
    const readiness = await import('./swap-onchain-submit-readiness');
    const preparation = {
      deadline: session.deadline,
      waitForQuote: () => readiness.prepareOnchainQuoteSubmit(getCurrent, session.deadline),
    };
    const prepared = mode?.prepare ? await mode.prepare(preparation) : await preparation.waitForQuote();
    if (!prepared) {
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
  const guardedContext = guardSwapSubmitContext(getCurrent);
  const isSubmitContextCurrent = () => {
    try { guardedContext();return true; } catch (error) {
      if (error instanceof SwapSubmitContextChanged) return false;
      throw error;
    }
  };
  const currentRuntimeInput = { ...getCurrent(), setStatus, isSubmitContextCurrent };
  const runtimeInput: UseSwapSubmitInput = onchainSubmit
    ? {
        ...currentRuntimeInput,
        onchainQuoteRecoveryAttempt: 0,
      }
    : currentRuntimeInput;
  const outcome = await runtime.runSwapSubmit(runtimeInput);
  if (!isSubmitContextCurrent()) {
    session.complete(session.sessionId);
    return;
  }
  // A reported failure ends this submit intent. A replacement route needs a new click.
  if (outcome === 'user-rejected' || outcome === 'requote-requested') {
    session.complete(session.sessionId);
    return;
  }
  if (onchainSubmit && lastRuntimeStatus === 'previewLoading') {
    session.transition(session.sessionId, 'waitingDependencies');
    const readiness = await import('./swap-onchain-submit-readiness');
    const refreshDeadline = Date.now() + readiness.ONCHAIN_SUBMIT_WAIT_MS;
    const refreshed = approvalFlow
      ? await readiness.preparePostApprovalOnchainSubmit(getCurrent, refreshDeadline)
      : await readiness.prepareOnchainQuoteSubmit(getCurrent, refreshDeadline);
    if (refreshed) {
      if (!approvalFlow) {
        const dependencyReadiness = await import('./swap-submit-readiness');
        if (!await dependencyReadiness.waitForExistingSubmitReadiness(getCurrent, refreshDeadline)) {
          session.transition(session.sessionId, 'failed');
          return;
        }
        session.transition(session.sessionId, 'buildingTransaction');
        lastRuntimeStatus = getCurrent().status;
        const retryOutcome = await runtime.runSwapSubmit({
          ...getCurrent(),
          setStatus,
          isSubmitContextCurrent,
          onchainQuoteRecoveryAttempt: 1,
        });
        if (retryOutcome === 'user-rejected' || retryOutcome === 'requote-requested') {
          session.complete(session.sessionId);
          return;
        }
      } else {
        setStatus(getCurrent().finalQuote?.needApprove ? 'approveReady' : 'readyToSwap');
      }
    } else {
      session.transition(session.sessionId, 'failed');
      return;
    }
  }

  if (!onchainSubmit && lastRuntimeStatus === 'previewLoading') {
    // standard/内盘提交已明确要求刷新可执行报价时，先释放 submit attempt，
    // 否则 quote scheduler 会一直被 buildingTransaction 阶段暂停。
    session.complete(session.sessionId);
    return;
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
