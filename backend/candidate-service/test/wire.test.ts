import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateWireEncoder, candidateWireDecoder } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire';
import { packCandidateGroups, type CandidateStreamEvent, type CandidateQuoteGroup } from '../../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { Pool, PoolSnapshot, QuoteLeg } from '../../../src/ecosystems/evm/domains/swap-aggregator/types';
import { candidateGroupIdentity } from '../../../src/ecosystems/evm/domains/swap-aggregator/candidate-group-identity';
import { readCandidateStream } from '../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/backend-candidates';
import { CandidateStream } from '../candidate-stream';
const zero='0x0000000000000000000000000000000000000000',a='0x1111111111111111111111111111111111111111',b='0x2222222222222222222222222222222222222222';
const base:Pool={protocol:0,source:a,pool:b,reader:zero,sourceIndex:0n,key:{currency0:a,currency1:b,fee:2500,tickSpacing:0,hooks:zero}};
const snapshot:PoolSnapshot={state:1,depth:123n,reserve0:(1n<<112n)-1n,reserve1:10n,sqrtPriceX96:0n,tick:0,lpFee:2500,protocolFee:0};
const leg:QuoteLeg={adapter:a,tokenIn:a,tokenOut:b,protocol:0,data:'0x1234',context:'0x'};
const group:CandidateQuoteGroup={id:'route',revision:'one',legs:[leg,{...leg,adapter:b}],group:{currencies:[a,b],nodes:[{leg:1n,next:[]},{leg:0n,next:[]}],roots:[1n,0n]}};
const event=(sequence:number,groups=[group],pools=[base],poolStates=[{snapshot,observedAt:1234567890}]):CandidateStreamEvent =>
  ({version:1,requestId:'wire',sequence,type:'candidates',groups,pools,poolStates});

test('stream dictionaries preserve EI/EO leg order, branches, hook data and exact contract inputs',()=>{
  for(const eo of [false,true]){
    const encode=candidateWireEncoder(),decode=candidateWireDecoder();
    const g={...group,group:{...group.group,roots:eo?[0n,1n]:[1n,0n]}};
    const first=decode(JSON.parse(JSON.stringify(encode(event(1,[g])))));
    assert.equal(first.type,'candidates');if(first.type!=='candidates')return;
    assert.deepEqual(packCandidateGroups(first.groups),packCandidateGroups([g]));
    assert.equal(candidateGroupIdentity(first.groups[0]),candidateGroupIdentity(g));
    assert.deepEqual(first.pools,[base]);assert.deepEqual(first.poolStates,[{snapshot,observedAt:1234567890}]);
    const second=encode(event(2,[{...g,id:'another',revision:'two'}]));
    assert.equal(second.type,'candidates');if(second.type!=='candidates')return;
    assert.deepEqual(second.pools,[]);assert.deepEqual(second.legs,[]);assert.deepEqual(second.states,[]);
    const restored=decode(second);if(restored.type!=='candidates')return;
    assert.deepEqual(packCandidateGroups(restored.groups),packCandidateGroups([g]));
    assert.deepEqual(restored.pools,[]);
    const changed=encode(event(3,[],[base],[{snapshot:{...snapshot,reserve1:11n},observedAt:1234567891}]));
    assert.equal(changed.type,'candidates');if(changed.type!=='candidates')return;
    assert.equal(changed.pools.length,0);assert.equal(changed.states?.length,1);
    assert.deepEqual(decode(changed),event(3,[],[base],[{snapshot:{...snapshot,reserve1:11n},observedAt:1234567891}]));
  }
});
test('all supported pool protocols retain nonzero metadata and full-width state',()=>{
  const pools:Pool[]=[base,
    {...base,protocol:1,sourceIndex:2n,key:{...base.key,tickSpacing:-60}},
    {...base,protocol:2,pool:zero,reader:b,key:{...base.key,hooks:b}},
    ...([4,5] as const).map((protocol):Pool=>({...base,protocol,reader:a,pool:zero,
      infinityKey:{currency0:a,currency1:b,hooks:b,poolManager:a,fee:100,parameters:`0x${'ab'.repeat(32)}` as const}}))];
  const states=pools.map(p=>({observedAt:1234,snapshot:{...snapshot,depth:(1n<<256n)-1n,sqrtPriceX96:1n<<159n,tick:p.protocol===5?8395203:-123,protocolFee:123}}));
  const input=event(1,[group],pools,states);
  assert.deepEqual(candidateWireDecoder()(JSON.parse(JSON.stringify(candidateWireEncoder()(input)))),input);
});
test('compact decoding rejects missing references, cycles, mixed versions and truncated streams',async()=>{
  const packet=candidateWireEncoder()(event(1));
  if(packet.type!=='candidates')throw Error('fixture');
  const invalid=(modify:(e:Extract<typeof packet,{type:'candidates'}>)=>void)=>{const copy=structuredClone(packet);modify(copy);assert.throws(()=>candidateWireDecoder()(copy));};
  invalid(e=>{e.groups[0].legs[0]=99;});
  invalid(e=>{e.groups[0].nodes[0].next=[0];});
  invalid(e=>{e.groups[0].roots=[-1];});
  invalid(e=>{e.states![0].pool=99;});
  invalid(e=>{e.states![0].depth=(1n<<256n).toString();});
  invalid(e=>{e.states=[];});
  invalid(e=>{e.legs[0].adapter='bad' as typeof a;});
  const consume=async(text:string)=>{for await(const _ of readCandidateStream(new Response(text),'wire',new AbortController().signal)){}};
  await assert.rejects(consume(JSON.stringify(packet)+'\n'),/TRUNCATED/);
  await assert.rejects(consume(JSON.stringify(packet)+'\n'+JSON.stringify({version:1,requestId:'wire',sequence:2,type:'end',complete:true})+'\n'),/SEQUENCE/);
});
test('compact NDJSON works with byte-sized chunks and retains immediate flushed delivery',async()=>{
  const origin=new CandidateStream(new AbortController().signal,5000,16*1024*1024,true);
  const chunks:Buffer[]=[];origin.on('data',chunk=>chunks.push(Buffer.from(chunk)));
  await origin.send(event(1));
  await origin.send({version:1,requestId:'wire',sequence:2,type:'end',complete:true});origin.push(null);
  await new Promise<void>(resolve=>origin.on('end',resolve));
  const bytes=Buffer.concat(chunks);
  assert.equal(bytes.includes(Buffer.from('$uint')),false);
  const response=new Response(new ReadableStream({start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close();}}));
  const restored=[];for await(const e of readCandidateStream(response,'wire',new AbortController().signal))restored.push(e);
  assert.deepEqual(restored,[event(1),{version:1,requestId:'wire',sequence:2,type:'end',complete:true}]);
});
