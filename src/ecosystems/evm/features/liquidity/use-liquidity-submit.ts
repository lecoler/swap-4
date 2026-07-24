import { useCallback, useState } from 'preact/hooks';

export interface LiquiditySubmitLabels {
  submitting: string;
  approvingTokens: string;
  initializingPool: string;
  burningEmptyPosition: string;
  submitted: string;
  actionFailed: string;
}

export interface LiquiditySubmitControls {
  labels: LiquiditySubmitLabels;
  setStatus: (status: string) => void;
  setError: (error: string) => void;
  setHash: (hash: string) => void;
  clear: () => void;
}

export interface LiquiditySubmitResult {
  hash?: string;
  status?: string;
}

export type LiquiditySubmitTask = (controls: LiquiditySubmitControls) => Promise<LiquiditySubmitResult | void>;

interface UseLiquiditySubmitOptions {
  labels: LiquiditySubmitLabels;
  formatError?: (error: unknown, fallback: string) => string | Promise<string>;
}

export function useLiquiditySubmit(options: UseLiquiditySubmitOptions) {
  const { labels, formatError } = options;
  const [actionStatus, setActionStatus] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionHash, setActionHash] = useState('');
  const liquiditySubmitting =
    actionStatus === labels.submitting ||
    actionStatus === labels.approvingTokens ||
    actionStatus === labels.initializingPool ||
    actionStatus === labels.burningEmptyPosition;
  const shouldShowActionStatus = Boolean(actionStatus && !liquiditySubmitting);

  const resetAction = useCallback(() => {
    setActionStatus('');
    setActionError('');
    setActionHash('');
  }, []);

  const runLiquiditySubmit = useCallback(
    async (task: LiquiditySubmitTask): Promise<LiquiditySubmitResult | undefined> => {
      setActionStatus(labels.submitting);
      setActionError('');
      setActionHash('');
      try {
        const result = await task({
          labels,
          setStatus: setActionStatus,
          setError: setActionError,
          setHash: setActionHash,
          clear: resetAction,
        });
        if (result?.hash) setActionHash(result.hash);
        // 提交任务可以返回空字符串状态，用于“授权完成，等待用户再次确认”这类中间流程。
        setActionStatus(result?.status ?? labels.submitted);
        return result ?? { status: labels.submitted };
      } catch (error) {
        setActionStatus('');
        const formattedError = formatError
          ? await formatError(error, labels.actionFailed)
          : labels.actionFailed;
        setActionError(formattedError);
        return undefined;
      }
    },
    [formatError, labels, resetAction],
  );

  return {
    actionStatus,
    actionError,
    actionHash,
    liquiditySubmitting,
    shouldShowActionStatus,
    setActionStatus,
    setActionError,
    setActionHash,
    resetAction,
    runLiquiditySubmit,
  };
}
