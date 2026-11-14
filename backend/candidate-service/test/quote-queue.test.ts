import test from 'node:test';
import assert from 'node:assert/strict';
import { QuoteQueue,splitQuoteGroup } from '../quote-queue';
import { candidateGroupIdentity,createCandidateGroupIdentity } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import type { CandidateQuoteGroup } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
const a='0x1111111111111111111111111111111111111111' as const,b='0x2222222222222222222222222222222222222222' as const;
function graph(size=3):CandidateQuoteGroup{
  const legs=Array.from({length:size*3},(_,i)=>({tokenIn:a,tokenOut:b,adapter:a,protocol:0,data:`0x${i.toString(16).padStart(2,'0')}` as const,context:'0x' as const}));
  return {id:'graph',revision:'1',legs,group:{currencies:[a,b,a,b],roots:Array.from({length:size},(_,i)=>BigInt(i)),nodes:legs.map((_,i)=>({leg:BigInt(i),next:i>=size*2?[]:Array.from({length:size},(_,j)=>BigInt((Math.floor(i/size)+1)*size+j))}))}};
}
function routes(g:CandidateQuoteGroup){
  const result:string[]=[];
  const walk=(i:number,path:string[])=>{const node=g.group.nodes[i],next=[...path,g.legs[Number(node.leg)].data];
    if(!node.next.length)result.push(next.join('/'));else for(const n of node.next)walk(Number(n),next);};
  for(const n of g.group.roots)walk(Number(n),[]);return result.sort();
}
test('DAG splitting preserves every allowed route, including shared suffixes, without duplicates',()=>{
  const original=graph(),parts=[original];
  for(let i=0;i<parts.length;i++){
    const split=splitQuoteGroup(parts[i]);if(split){parts.splice(i,1,...split);i--;}
  }
  assert.equal(parts.length,27);
  assert.deepEqual(parts.flatMap(routes).sort(),routes(original));
  assert.equal(new Set(parts.map(candidateGroupIdentity)).size,27);
});
test('round identity reuse preserves canonical hashes and observes mutated legs, branches and currencies',()=>{
 const value=graph(),identity=createCandidateGroupIdentity();
 const original=identity(value);assert.equal(original,candidateGroupIdentity(value));assert.equal(identity({...value,id:'another-source'}),original);
 value.legs=value.legs.map((leg,i)=>i?leg:{...leg,context:'0x1234'});
 assert.notEqual(identity(value),original);assert.equal(identity(value),candidateGroupIdentity(value));
 value.group.roots=value.group.roots.slice(1);assert.equal(identity(value),candidateGroupIdentity(value));
 value.group.currencies=[b,a];assert.equal(identity(value),candidateGroupIdentity(value));
 value.group.nodes[0].next=[0n];assert.throws(()=>identity(value),/CANDIDATE_GROUP_SHAPE/);
});
test('a large batch is drained in bounded calls and retains all distinct candidates',()=>{
  const queue=new QuoteQueue(),groups=Array.from({length:40},(_,i)=>({...graph(),legs:graph().legs.map(l=>({...l,data:`0x${i.toString(16).padStart(2,'0')}${l.data.slice(2)}` as const}))}));
  queue.add(groups);const seen:string[]=[];
  while(queue.waiting){const job=queue.take()!;assert.ok(job.groups.reduce((n,g)=>n+g.group.nodes.length,0)<=64);seen.push(...job.groups.map(candidateGroupIdentity));queue.complete(job.groups);}
  assert.deepEqual(seen.sort(),groups.map(candidateGroupIdentity).sort());
});
test('a failed single graph is split until all routes complete; an in-flight duplicate cannot run twice',()=>{
  const queue=new QuoteQueue(),original=graph(),done:CandidateQuoteGroup[]=[];queue.add([original]);
  while(queue.waiting){const job=queue.take()!;queue.add(job.groups);
    if(routes(job.groups[0]).length>1)assert.equal(queue.recover(job,Error('out of gas'),Date.now()+30000),'split');
    else{done.push(...job.groups);queue.complete(job.groups);}
  }
  queue.add([original]);assert.equal(queue.waiting,false);
  assert.deepEqual(done.flatMap(routes).sort(),routes(original));assert.equal(queue.failed.size,0);
});
test('rate limit backoff is not bypassed by a repeated source; retry is bounded and cancellation can discard the queue',()=>{
  const queue=new QuoteQueue(),g=graph();queue.add([g]);const job=queue.take()!;
  assert.equal(queue.recover(job,Object.assign(Error('HTTP'),{status:429,retryAfter:'1'}),Date.now()+30000),'retry');
  queue.add([g]);assert.equal(queue.take(),undefined);assert.ok(queue.delay!>0);assert.equal(queue.completed.size,0);
  assert.equal(queue.recover({...job,attempt:1},Object.assign(Error('HTTP'),{status:429}),Date.now()+30000),'failed');
});
