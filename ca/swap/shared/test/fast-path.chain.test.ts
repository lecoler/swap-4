import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { decodeFunctionResult, encodeFunctionData, toHex, type Address, type Hex } from 'viem';
import { compileFastPath } from '../../../../scripts/compile-fast-path-quoter.mjs';
import { fastPathConfig, fastPathRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/fast-path-config';
import { ROUTER_CHAINS } from '../production-router.mjs';
import { EMPTY_BOUNDARY } from '../../../../src/ecosystems/evm/domains/swap-aggregator/candidate-request';
import { getMarketConfig } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-config';
import { MarketClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-client';
import { marketBoundary } from '../../../../src/ecosystems/evm/domains/swap-aggregator/market-mapper';
import { getAggregatorProfile } from '../../../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import type { Boundary } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';
import type { Token } from '../../../../src/ecosystems/evm/domains/trading/types';
import { FAST_QUOTERS } from '../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/fast-quoters';

const overrideFast='0x0000000000000000000000000000000000fa5701' as Address;
const meter='0x0000000000000000000000000000000000fa5702' as Address;
const user='0x1111111111111111111111111111111111111111' as Address;
const zero='0x0000000000000000000000000000000000000000' as Address;
const stringify=(v:unknown)=>JSON.stringify(v,(_k,x)=>typeof x==='bigint'?x.toString():x,2);
const context={recipient:user,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0};
const token=(chainId:number,address:Address):Token=>({chainId,address,symbol:'Sample',decimals:18});
const marketSamples:Record<number,Address[]>={
  56:['0xc51e7ffeea54a40c46fdff5cb50d08b499d5ffff','0xdab2eed4f4fd5eba93de7823d00b1369011352dc',
    '0xe3e95e6b59648624009471a5395c7c8fad107777','0xd012eb2c6bae391df55cce8fdd3d642311d66666',
    '0x8b2da39dfdfbdb1ed4a380a960ee28b5944e7777','0xa51e06144212ab1964335265375fcfe74cdfb0a7'],
  4663:['0xb59e839c2985ab9020050b53cb1727f7139926c7','0x4343e6dc91eda0a18c8e845d3ef5a8f3b8df3b85','0xa59cd236eb9e4152a438fd21b88e9582c0b18888'],
};
type Sample={name:string;tokenIn:Address;tokenOut:Address;amount:bigint;first?:Boundary;last?:Boundary;
  child?:Token;reverse?:boolean};
const fixtures:Record<number,{stable:Address;decimals:number;token?:Address}>={
  1:{stable:'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',decimals:6,token:'0x514910771af9ca656af840dff83e8264ecf986ca'},
  56:{stable:'0x55d398326f99059ff775485246999027b3197955',decimals:18,token:'0x87033d521f1a5db206860f2688ca161719f85187'},
  8453:{stable:'0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',decimals:6,token:'0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf'},
  42161:{stable:'0xaf88d065e77c8cc2239327c5edb3a432268e5831',decimals:6,token:'0x912ce59144191c1204e64559fe8253a0e49e6548'},
  196:{stable:'0x779ded0c9e1022225f8e0630b35a9b54be713736',decimals:6,token:'0x5a77f1443d16ee5761d310e38b62f77f726bc71c'},
  4663:{stable:'0x5fc5360d0400a0fd4f2af552add042d716f1d168',decimals:6,token:'0x5d102d1e69e77591d486aa4f663b3645151bbdf6'},
};
test('all six chain configurations resolve adapters, PGP remains excluded',()=>{
  for(const id of Object.keys(fixtures).map(Number)) expect(()=>fastPathConfig(id)).not.toThrow();
  expect(()=>fastPathConfig(860621)).toThrow('FAST_PATH_CHAIN_UNSUPPORTED');
});
test('request mapping reuses pool-backed market bindings and backend child metadata without chain reads',()=>{
  const profile=getAggregatorProfile(56),source=profile.sources.v4Sources[0];
  const a=fixtures[56].stable,b=fixtures[56].token!;
  const boundary={...EMPTY_BOUNDARY,enabled:true,tokenIn:a,tokenOut:b,pool:{
    ...EMPTY_BOUNDARY.pool,protocol:2 as const,source:source.manager,reader:source.stateView,
    key:{currency0:a,currency1:b,fee:3000,tickSpacing:60,hooks:zero}}};
  const req=fastPathRequest({chainId:56,inputToken:token(56,a),outputToken:token(56,b),
    amount:1n,maxHops:4n,context,last:boundary});
  expect(req.last.adapter).not.toBe(zero);expect(req.last.data.length).toBeGreaterThan(2);
  const child={...token(56,b),v2Routing:{routerAddress:user,additionalBaseAddresses:[a,a,zero,b]}};
  const mapped=fastPathRequest({chainId:56,inputToken:child,outputToken:token(56,a),amount:1n,maxHops:4n,context});
  expect(mapped.children).toEqual([{token:b,router:user,parents:[a]}]);
  expect(()=>fastPathRequest({chainId:1,inputToken:child,outputToken:token(1,a),amount:1n,maxHops:4n,context}))
    .toThrow('FAST_PATH_CHAIN_UNSUPPORTED');
});
test.runIf(!!process.env.FAST_PATH_REPORT)('FastPathQuoter multi-chain same-block EI EO comparison',async()=>{
  const dest=path.resolve(process.env.FAST_PATH_REPORT!);
  expect(dest.startsWith(path.resolve('.tmp')+path.sep)).toBe(true);
  await expect(fs.access(dest)).rejects.toThrow();
  const unseeded=(await fs.readFile('ca/swap/robinhood/FastPathQuoter.sol','utf8'))
    .replace('contract FastPathQuoter {','contract FastPathQuoterUnseeded {')
    .replace('if(amount==0)return;','return;');
  const artifacts=await compileFastPath({extraSources:{
    'FastPathMeasure.sol':{content:await fs.readFile('ca/swap/shared/test/FastPathMeasure.sol','utf8')},
    'FastPathQuoterUnseeded.sol':{content:unseeded}},
    contracts:['FastPathQuoter','FastPathQuoterUnseeded','LayeredPathQuoter','FixedRouteQuoter','FastPathMeasure']});
  const deployed=process.env.FAST_PATH_DEPLOYED==='1';
  const output:any={measuredAt:new Date().toISOString(),sourceHash:artifacts.FastPathQuoter.sourceHash,runtimeBytes:artifacts.FastPathQuoter.runtimeBytes,
    note:`Read-only current-chain state with ${deployed?'deployed FastPathQuoter':'local FastPathQuoter code override'}. Same-block baseline is prepare + deployed LayeredPathQuoter; fast lane is one quote call. Setup and independent cross-checks are separate. No deployment, signatures, env files, backend or third-party discovery.`,
    chains:[]};
  const save=async()=>{await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,stringify(output)+'\n');};
  const ids=(process.env.FAST_PATH_CHAINS??'56,1,8453,42161,196,4663').split(',').map(Number);
  let previous:any;
  if(process.env.FAST_PATH_COMPARE){
    const file=path.resolve(process.env.FAST_PATH_COMPARE);
    expect(file.startsWith(path.resolve('.tmp')+path.sep)).toBe(true);
    previous=JSON.parse(await fs.readFile(file,'utf8'));
  }
  for(const id of ids){
    const fast=deployed?FAST_QUOTERS[id]?.address:overrideFast;
    expect(fast).toBeDefined();
    const overrides={...deployed?{}:{[fast]:{code:artifacts.FastPathQuoter.runtime}},[meter]:{code:artifacts.FastPathMeasure.runtime}};
    const cfg=fastPathConfig(id),f=fixtures[id],chain=ROUTER_CHAINS.find(c=>c.id===id)!;
    const url=process.env[`FAST_PATH_RPC_${id}`]??chain.urls[0];
    const row:any={chainId:id,setupRpc:0,cases:[]};output.chains.push(row);await save();
    const rpc=async(method:string,params:unknown[])=>{
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(60000)});
      if(!response.ok)throw Error(`RPC_HTTP_${response.status}`);
      const body=await response.json();if(body.error)throw Object.assign(Error(body.error.message),{data:body.error.data});return body.result as Hex;
    };
    try{
      row.setupRpc++;expect(await rpc('eth_chainId',[])).toBe(toHex(id));
      const prior=previous?.chains.find((c:any)=>c.chainId===id);
      let block=prior?.block;
      if(!block){row.setupRpc++;block=await rpc('eth_blockNumber',[]);}
      row.block=block;
      const call=async(name:string,address:Address,fn:string,args:unknown[],unseeded=false)=>{
        const data=encodeFunctionData({abi:artifacts[name].abi,functionName:fn,args});
        const wrapped=encodeFunctionData({abi:artifacts.FastPathMeasure.abi,functionName:'measure',args:[address,data]});
        const start=performance.now();
        const raw=await rpc('eth_call',[{from:user,to:meter,data:wrapped,gas:toHex(50_000_000)},block,
          unseeded?{...overrides,[fast]:{code:artifacts.FastPathQuoterUnseeded.runtime}}:overrides]);
        const ms=Math.round(performance.now()-start);
        const [value,gas]=decodeFunctionResult({abi:artifacts.FastPathMeasure.abi,functionName:'measure',data:raw}) as [Hex,bigint];
        return {value:decodeFunctionResult({abi:artifacts[name].abi,functionName:fn,data:value}) as any,gas,ms};
      };
      const cases:Sample[]=[{name:'stable-wrapped',tokenIn:f.stable,tokenOut:cfg.wrapped,amount:10n*10n**BigInt(f.decimals)}];
      if(process.env.FAST_PATH_EXTENDED==='1'){
        cases.push({name:'native-stable',tokenIn:zero,tokenOut:f.stable,amount:10n**16n});
        if(f.token)cases.push({name:'stable-token',tokenIn:f.stable,tokenOut:f.token,amount:10n*10n**BigInt(f.decimals)});
      }
      if(process.env.FAST_PATH_MARKETS==='1'){
        const market=getMarketConfig(id);
        if(market&&marketSamples[id]){
          const client=new MarketClient(market,{call:async(args)=>{
            row.setupRpc++;
            return {data:await rpc('eth_call',[{to:args.to,data:args.data,gas:toHex(12_000_000)},block])};
          }});
          const classified=await client.classify(marketSamples[id]);
          row.classifications=classified;
          for(const cls of classified){
            if(cls.readStatus!==1||cls.launchStage!==1)continue;
            const profile=getAggregatorProfile(id);
            const last=marketBoundary(cls,false,market.deployment,{v3Sources:profile.sources.v3Sources,initCodeHashes:profile.initCodeHashes});
            if(!last)continue;
            cases.push({name:`internal-${cls.token}`,tokenIn:f.stable,tokenOut:cls.token,
              amount:1n*10n**BigInt(f.decimals),last,reverse:true});
          }
        }
        if(id===56){
          const parent='0x671ecbcb89ee3f85e2199294e723d309d98c4444' as Address;
          const child:Token={...token(id,'0xabe8f9d58a1a84a11b7e8b2c61f08458586b3a72'),v2Routing:{
            routerAddress:'0xc0e6eef914d7bb0d4e6f72bc64ed69383fdb06e4',additionalBaseAddresses:[parent]}};
          cases.push({name:'child-parent',tokenIn:child.address,tokenOut:parent,amount:10n*10n**18n,child,reverse:true});
          cases.push({name:'stable-child',tokenIn:f.stable,tokenOut:child.address,amount:1n*10n**18n,child,reverse:true});
        }
      }
      for(const sample of cases){
        if(process.env.FAST_PATH_SAMPLE&&!sample.name.toLowerCase().includes(process.env.FAST_PATH_SAMPLE.toLowerCase()))continue;
        let target:bigint|undefined;
        for(const eo of [false,true]){
          const item:any={sample:sample.name,mode:eo?'EO':'EI',tokenIn:sample.tokenIn,tokenOut:sample.tokenOut};row.cases.push(item);
          if(eo&&!target){item.error='EI_NO_OUTPUT_FOR_EO_TARGET';continue;}
          const req=fastPathRequest({chainId:id,
            inputToken:sample.child?.address===sample.tokenIn?sample.child:token(id,sample.tokenIn),
            outputToken:sample.child?.address===sample.tokenOut?sample.child:token(id,sample.tokenOut),
            amount:eo?target!:sample.amount,maxHops:4n,context,first:sample.first,last:sample.last});
          item.amount=req.amount;
          try{
            const a=await call('FastPathQuoter',fast,'quote',[req,cfg,eo]);
            item.fast={rpc:1,gas:a.gas,ms:a.ms,...a.value};
            const b=await call('FastPathQuoter',fast,'prepare',[req,cfg,eo]);
            const c=await call('LayeredPathQuoter',cfg.layeredQuoter,'quote',[b.value[0],cfg.fixedQuoter,cfg.executor,
              eo&&req.last.enabled?16_000_000n:4_000_000n,eo,0n,'0x']);
            item.baseline={rpc:2,gas:b.gas+c.gas,ms:b.ms+c.ms,prepareGas:b.gas,quoteGas:c.gas,
              prepareMs:b.ms,quoteMs:c.ms,result:c.value};
            item.currencies=b.value[0].groups.map((g:any)=>g.currencies);
            item.equal=stringify(a.value.result.quote)===stringify(c.value.quote);
            const old=prior?.cases.find((x:any)=>x.sample===sample.name&&x.mode===item.mode);
            if(old?.fast){
              item.before={gas:old.fast.gas,ms:old.fast.ms,counts:old.fast.counts};
              item.equalBefore=stringify(old.fast.result.quote)===stringify(a.value.result.quote);
              expect(item.equalBefore).toBe(true);
            }
            expect(a.value.result.status).toBe(0);expect(a.value.result.evaluationComplete).toBe(true);
            expect(c.value.status).toBe(0);expect(c.value.evaluationComplete).toBe(true);
            expect(item.equal).toBe(true);
            if(process.env.FAST_PATH_BOUNDARY_BASELINE==='1'&&(sample.first?.enabled||sample.last?.enabled)){
              const before=await call('FastPathQuoterUnseeded',fast,'quote',[req,cfg,eo],true);
              item.unseeded={gas:before.gas,ms:before.ms,...before.value,
                note:'Same code with only the fixed-leg reference read disabled; independent test RPC, not part of fast quote.'};
              item.equalUnseeded=stringify(before.value.result.quote)===stringify(a.value.result.quote);
              const oldQuote=before.value.result.quote,newQuote=a.value.result.quote;
              item.noWorseUnseeded=eo?newQuote.amountIn<=oldQuote.amountIn:newQuote.amountOut>=oldQuote.amountOut;
              expect(item.noWorseUnseeded).toBe(true);
            }
            if(!eo)target=a.value.result.quote.amountOut;
          }catch(e:any){
            item.error={message:String(e.message).slice(0,500),data:e.data};
            if(process.env.FAST_PATH_DIAG==='1'&&!item.fast){
              try{
                const b=await call('FastPathQuoter',fast,'prepare',[req,cfg,eo]);
                item.diagnostic={prepareGas:b.gas,prepared:b.value,groups:[]};
                for(const group of b.value[0].groups){
                  try{
                    const one=await call('LayeredPathQuoter',cfg.layeredQuoter,'quote',[
                      {...b.value[0],groups:[group]},cfg.fixedQuoter,cfg.executor,4_000_000n,eo,0n,'0x']);
                    item.diagnostic.groups.push({gas:one.gas,result:one.value});
                  }catch(error:any){item.diagnostic.groups.push({error:error.message,data:error.data});}
                }
              }catch(error:any){item.diagnostic={error:error.message,data:error.data};}
            }
          }
          await save();
        }
        if((sample.name==='stable-token'||sample.reverse)&&target){
          const reverse=(b?:Boundary)=>b?{...b,tokenIn:b.tokenOut,tokenOut:b.tokenIn}:undefined;
          cases.push({name:sample.name==='stable-token'?'token-stable':`${sample.name}-reverse`,
            tokenIn:sample.tokenOut,tokenOut:sample.tokenIn,amount:target,child:sample.child,
            first:reverse(sample.last),last:reverse(sample.first)});
        }
      }
    }catch(e:any){row.error={message:String(e.message).slice(0,500),data:e.data};}
    await save();
  }
  console.log(stringify(output.chains.map((c:any)=>({chainId:c.chainId,error:c.error,cases:c.cases.map((r:any)=>({
    sample:r.sample,mode:r.mode,error:r.error,gas:r.fast?.gas,ms:r.fast?.ms,rpc:r.fast?.rpc,baselineMs:r.baseline?.ms,
    equal:r.equal,counts:r.fast?.counts,status:r.fast?.result.status,complete:r.fast?.result.evaluationComplete,
  }))}))));
  expect(output.chains.flatMap((c:any)=>c.error?[c]:c.cases.filter((r:any)=>r.error))).toHaveLength(0);
},1_800_000);
