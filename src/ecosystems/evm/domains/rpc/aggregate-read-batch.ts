import { createPublicReadBatchClient } from './public-read-client';
import { executeAggregateReadPlan, type AggregateReadPlan, type AggregateReadResult } from './aggregate-read-plan';
import { markSelectedRpcBatchUnsupported } from './rpc-selector';
import type { ReadMulticallClient } from './read-multicall';

export interface AggregateReadPlanTask {
  source: string;
  plan: AggregateReadPlan;
}

type ExecuteAggregateReadPlan = typeof executeAggregateReadPlan;

interface AggregateReadBatchOptions {
  createBatchClient?: (chainId: number) => ReadMulticallClient | undefined;
  execute?: ExecuteAggregateReadPlan;
  markBatchUnsupported?: (chainId: number) => void;
}

function runTasks(input: {
  chainId: number;
  tasks: readonly AggregateReadPlanTask[];
  execute: ExecuteAggregateReadPlan;
  client?: ReadMulticallClient;
}): Promise<PromiseSettledResult<AggregateReadResult>[]> {
  return Promise.allSettled(input.tasks.map((task) => input.execute({
    chainId: input.chainId,
    source: task.source,
    plan: task.plan,
    client: input.client,
  })));
}

export async function executeAggregateReadPlansSettled(
  input: {
    chainId: number;
    tasks: readonly AggregateReadPlanTask[];
  },
  options: AggregateReadBatchOptions = {},
): Promise<PromiseSettledResult<AggregateReadResult>[]> {
  const execute = options.execute ?? executeAggregateReadPlan;
  const createBatchClient = options.createBatchClient ?? createPublicReadBatchClient;
  const batchClient = createBatchClient(input.chainId);
  if (!batchClient) return runTasks({ ...input, execute });

  const batchResults = await runTasks({ ...input, execute, client: batchClient });
  if (!batchResults.every((result) => result.status === 'rejected')) return batchResults;

  const fallbackResults = await runTasks({ ...input, execute });
  if (fallbackResults.some((result) => result.status === 'fulfilled')) {
    (options.markBatchUnsupported ?? markSelectedRpcBatchUnsupported)(input.chainId);
    return fallbackResults;
  }
  return batchResults;
}
