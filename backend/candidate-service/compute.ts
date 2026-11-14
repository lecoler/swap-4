import type { Candidates,Pool,RouteSearchRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';
import { connectionScope } from './connection-scope';
import { candidateChain } from './chains';
import type { CandidateGroup,CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { HookFormulaRules } from './formula';
import { buildGroups } from './routes';
import type {PreparationTask,PreparationResult} from './preparation';

export interface ComputeTask {
  request:RouteSearchRequest;candidates:Candidates;input:CandidateStreamRequest;
  v2Fees:Readonly<Record<string,number>>;observedAt:number;expiresAt:number;
  hookRules:HookFormulaRules;allowZeroLiquidityFallback:boolean;retainAlternatives?:boolean;
}
export interface CandidateComputer {
  compute(key:string,task:ComputeTask,signal:AbortSignal):Promise<CandidateGroup[]>;
  scope?(key:string,task:ScopeTask,signal:AbortSignal):Promise<ScopeResult>;
  prepare?(key:string,task:PreparationTask,signal:AbortSignal):Promise<PreparationResult>;
}
export interface ScopeTask {input:CandidateStreamRequest;hints:SourcePool[];known:Pool[]}
export type ScopeResult=ReturnType<typeof connectionScope>;
export type WorkerTask={kind:'groups';value:ComputeTask}|{kind:'scope';value:ScopeTask}|{kind:'prepare';value:PreparationTask};
export type WorkerResult=CandidateGroup[]|ScopeResult|PreparationResult;
export function computeScope(task:ScopeTask,check:()=>void=()=>{}):ScopeResult{
  check();
  return connectionScope(task.input,task.hints,task.known,candidateChain(task.input.chainId),check);
}
export function computeGroups(task:ComputeTask,check:()=>void=()=>{}){
  check();
  return buildGroups(task.request,task.candidates,task.input,task.v2Fees,task.observedAt,task.expiresAt,
    task.hookRules,task.allowZeroLiquidityFallback,check,task.retainAlternatives);
}
