import type { Candidates,RouteSearchRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { CandidateGroup,CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { HookFormulaRules } from './formula';
import { buildGroups } from './routes';

export interface ComputeTask {
  request:RouteSearchRequest;candidates:Candidates;input:CandidateStreamRequest;
  v2Fees:Readonly<Record<string,number>>;observedAt:number;expiresAt:number;
  hookRules:HookFormulaRules;allowZeroLiquidityFallback:boolean;
}
export interface CandidateComputer {
  compute(key:string,task:ComputeTask,signal:AbortSignal):Promise<CandidateGroup[]>;
}
export function computeGroups(task:ComputeTask,check:()=>void=()=>{}){
  check();
  return buildGroups(task.request,task.candidates,task.input,task.v2Fees,task.observedAt,task.expiresAt,
    task.hookRules,task.allowZeroLiquidityFallback,check);
}
