import Fastify from 'fastify';
import { quoteConfig } from './adapter-config';
import { ADAPTER_CONFIG_CHANGED } from '../../src/ecosystems/evm/domains/swap-aggregator/adapter-config';
import { isAddress } from 'viem';
import { parseCandidates,type CandidateStreamRequest } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import type { CandidateService } from './service';
import { CandidateStream } from './candidate-stream';
import { CANDIDATE_COMPACT_MEDIA } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire';
import type { QuoteService } from './quote-service';
import { quoteDeployment } from './chains';
import { logReport,type Reporter } from './diagnostics';
import type { QuoteStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';
import { registerSolanaProxy } from './solana-proxy';
// Match the ABI encoder: lowercase and valid EIP-55 are accepted; invalid mixed case is a 400.
const address=(a:unknown)=>typeof a==='string'&&isAddress(a);
const hex=(a:unknown)=>typeof a==='string'&&/^0x(?:[\da-f]{2})*$/i.test(a)&&a.length<=16386;
export function validateRequest(value:unknown):CandidateStreamRequest{
  const r=value as CandidateStreamRequest;
  const fields=['version','requestId','chainId','tokenIn','tokenOut','amount','exactOutput','maxHops','context','account','first','last','knownPools','tokenDecimals','children','history','metric'];
  if(!r||Object.keys(r).some(k=>!fields.includes(k)))throw Error('INVALID_REQUEST_FIELDS');
  if(r.history!==undefined&&typeof r.history!=='boolean')throw Error('INVALID_REQUEST');
  if(r.metric!==undefined&&typeof r.metric!=='boolean')throw Error('INVALID_REQUEST');
  if(!r||r.version!==1||typeof r.requestId!=='string'||r.requestId.length>128||!Number.isSafeInteger(r.chainId)||r.chainId===860621||
    !address(r.tokenIn)||!address(r.tokenOut)||r.tokenIn.toLowerCase()===r.tokenOut.toLowerCase()||
    typeof r.amount!=='string'||! /^[1-9]\d{0,77}$/.test(r.amount)||BigInt(r.amount)>=(1n<<256n)||
    typeof r.exactOutput!=='boolean'||!Number.isInteger(r.maxHops)||r.maxHops<1||r.maxHops>4||
    !r.context||!address(r.context.recipient)||r.account!==undefined&&!address(r.account)||
    ![r.context.finalTransferBps,r.context.feeCollectionBps,r.context.feePayoutBps].every(v=>Number.isInteger(v)&&v>=0&&v<10000)||
    !Array.isArray(r.children)||r.children.length>16||!Array.isArray(r.knownPools)||r.knownPools.length>128||
    !r.tokenDecimals||Object.keys(r.tokenDecimals).length>128||Object.entries(r.tokenDecimals).some(([a,n])=>!address(a)||!Number.isInteger(n)||n<0||n>255))throw Error('INVALID_REQUEST');
  const validPool=(p:CandidateStreamRequest['knownPools'][number])=>p&&[0,1,2,4,5].includes(p.protocol)&&address(p.source)&&address(p.reader)&&address(p.pool)&&
    p.key&&address(p.key.currency0)&&address(p.key.currency1)&&address(p.key.hooks)&&Number.isInteger(p.key.fee)&&p.key.fee>=0&&p.key.fee<=0xffffff&&
    Number.isInteger(p.key.tickSpacing)&&p.key.tickSpacing>=-8388608&&p.key.tickSpacing<=8388607&&typeof p.sourceIndex==='bigint'&&p.sourceIndex>=0n&&p.sourceIndex<(1n<<256n)&&
    (p.infinityKey===undefined||p.infinityKey&&[p.infinityKey.currency0,p.infinityKey.currency1,p.infinityKey.hooks,p.infinityKey.poolManager].every(address)&&
      Number.isInteger(p.infinityKey.fee)&&p.infinityKey.fee>=0&&p.infinityKey.fee<=0xffffff&&typeof p.infinityKey.parameters==='string'&&/^0x[\da-f]{64}$/i.test(p.infinityKey.parameters));
  if(r.knownPools.some(p=>!validPool(p))||r.children.some(c=>!address(c.token)||!address(c.factory)||c.router!==undefined&&!address(c.router)||!Array.isArray(c.parents)||!c.parents.length||c.parents.length>16||!c.parents.every(address)))throw Error('INVALID_REQUEST');
  for(const b of [r.first,r.last])if(!b||typeof b.enabled!=='boolean'||typeof b.internalMarket!=='boolean'||!address(b.tokenIn)||!address(b.tokenOut)||!address(b.adapter)||!hex(b.data)||!validPool(b.pool))throw Error('INVALID_BOUNDARY');
  if(r.first.enabled&&r.first.tokenIn.toLowerCase()!==r.tokenIn.toLowerCase()||r.last.enabled&&r.last.tokenOut.toLowerCase()!==r.tokenOut.toLowerCase())throw Error('BOUNDARY_ENDPOINT_MISMATCH');
  return r;
}
export function candidateApp(resolve:(chainId:number,metric?:boolean)=>CandidateService,resolveQuote?:(chainId:number,metric?:boolean)=>QuoteService,candidateBenchmark=false,report:Reporter=logReport){
  const app=Fastify({logger:false,bodyLimit:256*1024});
  registerSolanaProxy(app,{report});
  app.get('/quote/config',async(_request,reply)=>reply.header('cache-control','no-store').send(quoteConfig));
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json',{parseAs:'string'},(_req,body,done)=>{try{done(null,parseCandidates(String(body)));}catch{done(Object.assign(Error('INVALID_JSON'),{statusCode:400}));}});
  // Only the local comparison harness exposes raw candidates. Production
  // exposes v3 quotes; the retired public v2 route is not registered.
  if(candidateBenchmark)app.post('/internal/benchmark/candidates',async(request,reply)=>{
    let input:CandidateStreamRequest,service:CandidateService;
    try{input=validateRequest(request.body);service=resolve(input.chainId,input.metric===true);}catch{return reply.code(400).send({error:'INVALID_REQUEST_OR_CHAIN'});}
    const controller=new AbortController(),stream=new CandidateStream(controller.signal,5000,16*1024*1024,
      request.headers.accept===CANDIDATE_COMPACT_MEDIA);
    stream.once('error',()=>controller.abort());
    const cancel=()=>{if(!reply.raw.writableEnded)controller.abort();};reply.raw.on('close',cancel);
    reply.header('content-type','application/x-ndjson; charset=utf-8').header('cache-control','no-store').header('x-accel-buffering','no');
    void service.stream(input,event=>stream.send(event),controller.signal)
      .then(()=>{if(!stream.destroyed)stream.push(null);},()=>stream.destroy(Error('CANDIDATE_PREPARATION_FAILED')))
      .finally(()=>reply.raw.removeListener('close',cancel));
    return reply.send(stream);
  });
  if(resolveQuote)app.post('/v3/quote',async(request,reply)=>{
    const started=performance.now();
    let input:CandidateStreamRequest,service:QuoteService;
    try{
      input=validateRequest(request.body);
      const deployment=quoteDeployment(input.chainId,input.metric===true),adapters=new Set([
        ...Object.entries(deployment.contracts).flatMap(([name,value])=>name.endsWith('Adapter')&&value?[value.toLowerCase()]:[]),
        ...Object.values(deployment.sourceAdapters??{}).map(a=>a.toLowerCase()),...(deployment.routerMarkets??[]).map(m=>m.adapter.toLowerCase())]);
      for(const boundary of [input.first,input.last])if(boundary.enabled&&boundary.internalMarket&&!adapters.has(boundary.adapter.toLowerCase()))throw Error(ADAPTER_CONFIG_CHANGED);
      service=resolveQuote(input.chainId,input.metric===true);
    }catch(error){return reply.code(400).send({error:error instanceof Error&&error.message===ADAPTER_CONFIG_CHANGED?ADAPTER_CONFIG_CHANGED:'INVALID_REQUEST_OR_CHAIN'});}
    const controller=new AbortController(),stream=new CandidateStream(controller.signal);
    const context={chainId:input.chainId,requestId:input.requestId,streamId:request.id};
    const elapsed=()=>Math.round(performance.now()-started);
    let firstQuoteMs:number|null=null,finished=false,streamError=false;
    let end:Extract<QuoteStreamEvent,{type:'end'}>|undefined;
    const finish=(reason:string)=>{
      if(finished)return;
      finished=true;
      report('QUOTE_STREAM_FINISHED',{...context,reason,elapsedMs:elapsed(),firstQuoteMs,hasQuote:firstQuoteMs!==null,
        ...(end&&{sourcesComplete:end.sourcesComplete,evaluationComplete:end.evaluationComplete})});
    };
    stream.once('error',()=>{
      if(!controller.signal.aborted&&!reply.raw.destroyed)streamError=true;
      controller.abort();
    });
    reply.raw.once('finish',()=>finish(end&&!streamError?'COMPLETED':'STREAM_ERROR'));
    reply.raw.once('close',()=>{
      if(!reply.raw.writableFinished){
        finish(streamError?'STREAM_ERROR':'CLIENT_CLOSED');
        controller.abort();
      }
    });
    reply.header('content-type','application/x-ndjson; charset=utf-8').header('cache-control','no-store').header('x-accel-buffering','no');
    void service.stream(input,async event=>{
      await stream.send(event);
      if(finished)return;
      if(event.type==='quote'&&firstQuoteMs===null){
        firstQuoteMs=elapsed();
        report('QUOTE_FIRST_SENT',{...context,reason:'FIRST_QUOTE',firstQuoteMs});
      }
      if(event.type==='end')end=event;
    },controller.signal).then(()=>{if(!stream.destroyed)stream.push(null);},()=>{
      if(!controller.signal.aborted)streamError=true;
      stream.destroy(Error('QUOTE_STREAM_FAILED'));
    });
    return reply.send(stream);
  });
  return app;
}
