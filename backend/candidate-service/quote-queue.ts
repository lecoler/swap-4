import { createCandidateGroupIdentity } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import type { CandidateQuoteGroup } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { failureDetails } from './diagnostics';

// Budgets divide work, never truncate the set of pools or allowed continuations.
const NODE_BUDGET=64,BYTE_BUDGET=48*1024;
export function quoteCost(groups:readonly CandidateQuoteGroup[]){
  let nodes=0,bytes=0;
  for(const {group,legs} of groups){
    nodes+=group.nodes.length;
    bytes+=192+32*(group.currencies.length+group.roots.length)+
      group.nodes.reduce((n,node)=>n+128+32*node.next.length,0)+
      legs.reduce((n,leg)=>n+320+Math.ceil((leg.data.length-2)/64)*32+Math.ceil((leg.context.length-2)/64)*32,0);
  }
  return {groups:groups.length,nodes,bytes};
}

/** Partition one currency frontier. Every original route crosses it exactly once. */
export function splitQuoteGroup(input:CandidateQuoteGroup):CandidateQuoteGroup[]|undefined{
  const {group}=input,layers=new Map<number,number[]>();
  const visit=(index:number,depth:number)=>{
    const layer=layers.get(depth)??[];if(layer.includes(index))return;
    layer.push(index);layers.set(depth,layer);
    for(const next of group.nodes[index].next)visit(Number(next),depth+1);
  };
  for(const root of group.roots)visit(Number(root),0);
  const frontier=[...layers.values()].filter(layer=>layer.length>1).sort((a,b)=>b.length-a.length)[0];
  if(!frontier)return;
  const pivot=Math.ceil(frontier.length/2),whole=new Set(frontier);
  return [frontier.slice(0,pivot),frontier.slice(pivot)].map((part,partIndex)=>{
    const allowed=new Set(part),survives=new Set<number>();
    for(let i=group.nodes.length-1;i>=0;i--){
      const node=group.nodes[i];
      if(whole.has(i)&&!allowed.has(i))continue;
      if(!node.next.length||node.next.some(n=>survives.has(Number(n))))survives.add(i);
    }
    const reached=new Set<number>();
    const reach=(i:number)=>{if(!survives.has(i)||reached.has(i))return;reached.add(i);for(const n of group.nodes[i].next)reach(Number(n));};
    for(const root of group.roots)reach(Number(root));
    const indices=[...reached].sort((a,b)=>a-b),mapping=new Map(indices.map((n,i)=>[n,BigInt(i)]));
    const legIndices=[...new Set(indices.map(i=>Number(group.nodes[i].leg)))],legs=new Map(legIndices.map((n,i)=>[n,BigInt(i)]));
    return {...input,id:`${input.id}/${partIndex}`,legs:legIndices.map(i=>input.legs[i]),group:{...group,
      roots:group.roots.filter(n=>reached.has(Number(n))).map(n=>mapping.get(Number(n))!),
      nodes:indices.map(i=>({leg:legs.get(Number(group.nodes[i].leg))!,next:group.nodes[i].next.filter(n=>reached.has(Number(n))).map(n=>mapping.get(Number(n))!)}))}};
  });
}

export interface QuoteJob {id:number;parentId?:number;groups:CandidateQuoteGroup[];attempt:number;readyAt:number}
export class QuoteQueue {
  constructor(readonly identity=createCandidateGroupIdentity()){}
  private serial=0;
  readonly completed=new Set<string>();
  readonly failed=new Set<string>();
  private active=new Set<string>();
  private expanded=new Set<string>();
  private pending=new Map<string,CandidateQuoteGroup>();
  private retries:QuoteJob[]=[];
  private known(key:string){return this.completed.has(key)||this.active.has(key)||this.expanded.has(key)||this.failed.has(key);}
  add(groups:readonly CandidateQuoteGroup[]){for(const group of groups){const key=this.identity(group);if(!this.known(key))this.pending.set(key,group);}}
  claim(groups:readonly CandidateQuoteGroup[]){
    const claimed:CandidateQuoteGroup[]=[];
    for(const group of groups){const key=this.identity(group);if(this.known(key))continue;this.active.add(key);this.pending.delete(key);claimed.push(group);}
    return claimed;
  }
  complete(groups:readonly CandidateQuoteGroup[]){for(const group of groups){const key=this.identity(group);this.active.delete(key);this.pending.delete(key);this.failed.delete(key);this.completed.add(key);}}
  release(groups:readonly CandidateQuoteGroup[]){for(const group of groups)this.active.delete(this.identity(group));this.add(groups);}
  take():QuoteJob|undefined{
    const now=Date.now(),index=this.retries.findIndex(job=>job.readyAt<=now);
    if(index>=0){
      const job=this.retries.splice(index,1)[0];
      // Reserved during backoff so another source cannot bypass Retry-After.
      job.groups=job.groups.filter(g=>!this.completed.has(this.identity(g)));
      if(job.groups.length)return job;
      return this.take();
    }
    const groups:CandidateQuoteGroup[]=[];let nodes=0,bytes=0;
    for(const [key,group] of this.pending){
      if(this.known(key)){this.pending.delete(key);continue;}
      const cost=quoteCost([group]);
      if(groups.length&&(nodes+cost.nodes>NODE_BUDGET||bytes+cost.bytes>BYTE_BUDGET))break;
      groups.push(group);nodes+=cost.nodes;bytes+=cost.bytes;
    }
    if(groups.length)return {id:++this.serial,groups:this.claim(groups),attempt:0,readyAt:now};
  }
  recover(job:QuoteJob,error:unknown,retryDeadline:number,split=splitQuoteGroup):'split'|'retry'|'failed'|'complete'{
    // Successful pages commit immediately. Recovery owns only the unfinished
    // suffix, including when the next page throws instead of returning a cursor.
    const originalSize=job.groups.length;
    job={...job,groups:job.groups.filter(g=>!this.completed.has(this.identity(g)))};
    if(!job.groups.length)return 'complete';
    const kind=failureDetails(error);
    if(kind.split){
      const resumed=job.groups.length<originalSize;
      const pieces=resumed?[job.groups]:job.groups.length>1?[job.groups.slice(0,Math.ceil(job.groups.length/2)),job.groups.slice(Math.ceil(job.groups.length/2))]:
        split(job.groups[0])?.map(g=>[g]);
      if(pieces){
        for(const group of job.groups){const key=this.identity(group);this.active.delete(key);if(!resumed&&job.groups.length===1)this.expanded.add(key);}
        for(const part of pieces){const groups=this.claim(part);if(groups.length)this.retries.push({id:++this.serial,parentId:job.id,groups,attempt:job.attempt,readyAt:Date.now()});}
        return 'split';
      }
    }
    const readyAt=Date.now()+kind.retryAfterMs;
    if(kind.retry&&job.attempt<1&&readyAt<retryDeadline){this.retries.push({...job,attempt:job.attempt+1,readyAt});return 'retry';}
    for(const group of job.groups){const key=this.identity(group);this.active.delete(key);if(!this.completed.has(key))this.failed.add(key);}
    return 'failed';
  }
  get waiting(){return this.pending.size>0||this.retries.length>0;}
  get delay(){return this.retries.length?Math.max(0,Math.min(...this.retries.map(j=>j.readyAt))-Date.now()):undefined;}
}
