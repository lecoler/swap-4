import fs from 'node:fs/promises';
import path from 'node:path';
import { createPublicClient, decodeErrorResult, encodeAbiParameters, encodeFunctionData, getAddress, http, keccak256, parseAbi, parseAbiParameters, toHex } from 'viem';
import { ROOT } from '../compile.mjs';
import { TAX_MANIFEST, TAX_SAMPLE, readTaxJson, taxSimulatorCandidate } from './tax-simulator.mjs';
import { ZERO, MAX, OTHER } from '../../test/vm.mjs';
import { RPC } from '../../../../../scripts/lib/robinhood-v4-validation.mjs';

export async function validateTaxSimulator({deployed=false,outputPath,chain:CHAIN}={}) {
  const rpc=createPublicClient({transport:http(RPC,{timeout:60000,retryCount:1})});
  const manifest=deployed?await readTaxJson(path.join(ROOT,TAX_MANIFEST)):undefined;
  if(deployed&&manifest?.status!=='complete')throw Error('No verified tax deployment');
  const candidate=await taxSimulatorCandidate(rpc,BigInt(manifest?.nonce??200000),{owner:manifest?.owner});
  const {contract,artifact,runtime,base}=candidate;
  if(deployed&&keccak256(await rpc.getCode({address:contract.address}))!==keccak256(runtime))throw Error('Tax runtime mismatch');
  if(!deployed&&(await rpc.getCode({address:contract.address})))throw Error('Candidate simulation address is occupied');
  const fixed=await readTaxJson(path.join(ROOT,'artifacts/FixedRouteQuoter.json'));
  const codeOverride=deployed?{}:{[contract.address]:{code:runtime,balance:toHex(TAX_SAMPLE)}};
  const enc=(types,values)=>encodeAbiParameters(parseAbiParameters(types),values);
  const leg=(a,b,protocol,data)=>({tokenIn:a,tokenOut:b,protocol,data,context:'0x',adapter:protocol===0?base.contracts.UniswapV2Adapter
    :protocol===1?base.contracts.UniswapV3Adapter:protocol===2?base.contracts.UniswapV4Adapter:ZERO});
  const wrap=leg(ZERO,CHAIN.weth,3,'0x');
  const key=(currency0,currency1,fee,tickSpacing,hooks=ZERO)=>({currency0,currency1,fee,tickSpacing,hooks});
  const v4=(a,b,k)=>leg(a,b,2,enc('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)',[{key:k,hookData:'0x'}]));
  const samples=[];
  for(const [name,token] of [['v2','0x5d102d1e69e77591d486aa4f663b3645151bbdf6'],['v2-tax','0x862cdccb67c8a22fdb247d09a08b1dad09447777']]){
    const pair=await rpc.readContract({address:CHAIN.factory2,abi:parseAbi(['function getPair(address,address) view returns(address)']),functionName:'getPair',args:[CHAIN.weth,token]});
    if(pair===ZERO)throw Error(`Missing ${name} sample pool`);
    samples.push({name,token,outputTaxBps:name==='v2-tax'?500:200,path:[wrap,leg(CHAIN.weth,token,0,enc('address',[pair]))]});
  }
  const pool='0x52e65b17fb6e5ba00ed806f37afcd2daa50271ca';
  const poolAbi=parseAbi(['function token0() view returns(address)','function token1() view returns(address)','function fee() view returns(uint24)']);
  const [t0,t1,fee]=await Promise.all(['token0','token1','fee'].map(functionName=>rpc.readContract({address:pool,abi:poolAbi,functionName})));
  if(![t0.toLowerCase(),t1.toLowerCase()].includes(CHAIN.weth))throw Error('V3 sample pair changed');
  const token=getAddress(t0).toLowerCase()===CHAIN.weth?t1:t0;
  samples.push({name:'v3',token,feeEdge:MAX,path:[wrap,leg(CHAIN.weth,token,1,enc('address,uint24',[pool,fee]))]});
  const nativeNvda=v4(ZERO,CHAIN.nvda,key(ZERO,CHAIN.nvda,500,10));
  samples.push({name:'v4',token:CHAIN.nvda,path:[nativeNvda]});
  const ai='0x2e8c31162b855a2ffa90f6f8634643ad6f111e18';
  samples.push({name:'v4-hook-multihop',token:ai,path:[nativeNvda,v4(CHAIN.nvda,ai,key(ai,CHAIN.nvda,8388608,8,'0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544'))]});
  const results=[];
  for(const sample of samples){
    const plan=await rpc.readContract({address:candidate.quoter,abi:fixed.abi,functionName:'buildPlan',args:[sample.path,sample.feeEdge??0n,false]});
    const funding={nativeAmount:TAX_SAMPLE,plan},emptyFunding={nativeAmount:TAX_SAMPLE,plan:{segments:[],feeNode:MAX}};
    let target=0n;
    for(const mode of ['ei','transfer','eo']){
      const path=mode==='eo'&&sample.outputTaxBps?sample.path.map((leg,i)=>i===sample.path.length-1
        ?{...leg,context:enc('(uint16 fundingBps,uint16[] outputBps,uint16[] paymentBps)',[{fundingBps:0,outputBps:[sample.outputTaxBps],paymentBps:[0]}])}:leg):sample.path;
      const pathPlan=mode==='eo'?await rpc.readContract({address:candidate.quoter,abi:fixed.abi,functionName:'buildPlan',args:[path,sample.feeEdge??0n,true]}):plan;
      const functionName=mode==='transfer'?'simulateTransferTax':'simulatePathTax';
      const request=mode==='transfer'?{token:sample.token,recipient:OTHER,funding,gasLimit:20000000n}
        :{tokenIn:ZERO,tokenOut:sample.token,funding:emptyFunding,plan:pathPlan,exactOutput:mode==='eo',amountOut:mode==='eo'?target:0n,gasLimit:20000000n};
      const row={name:sample.name,mode,token:sample.token};results.push(row);const start=Date.now();
      try{
        await rpc.request({method:'eth_call',params:[{from:OTHER,to:contract.address,data:encodeFunctionData({abi:artifact.abi,functionName,args:[request]}),gas:toHex(22000000n)},'latest',codeOverride]});
        row.error='Unexpected normal return';
      }catch(error){
        let e=error,data;for(let i=0;i<8&&e;i++,e=e.cause)if(typeof e.data==='string'){data=e.data;break;}
        if(data)try{
          const decoded=decodeErrorResult({abi:artifact.abi,data});row.result=decoded;
          row.success=decoded.errorName===(mode==='transfer'?'TransferTaxResult':'PathTaxResult');
          if(mode==='ei'&&row.success)target=decoded.args[1].actual.amountOutReceived/4n;
        }catch{row.error='Undecodable revert';}
        else row.error='RPC call failed without revert data';
      }
      row.ms=Date.now()-start;
      console.log(`${sample.name} ${mode}: ${row.success?'measured':row.result?.errorName??row.error} (${row.ms} ms)`);
    }
  }
  const report={chainId:4663,deployed,sourceHash:artifact.sourceHash,helper:contract.address,gas:22000000,nativeSample:TAX_SAMPLE,results};
  const file=outputPath??path.resolve(ROOT,`../../../.tmp/tax-helper-${deployed?'deployed':'candidate'}-validation.json`);
  await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,JSON.stringify(report,(_key,value)=>typeof value==='bigint'?value.toString():value,2)+'\n');
  return report;
}
