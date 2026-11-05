import { createHash } from 'node:crypto';
import { failureDetails, type Reporter } from './diagnostics';

export interface RpcHealthRecord {
  version:1; until:number; failures:number; step:number; kind:'network'|'access'|'rate';
}
export interface RpcHealthStore {
  loadRpcHealth(keys:string[]):Promise<(RpcHealthRecord|undefined)[]>;
  saveRpcHealth(key:string,value:RpcHealthRecord|undefined):Promise<void>;
}
export const rpcHealthKey=(chain:number,url:string)=>`candidate:rpc-health:1:${chain}:${createHash('sha256').update(url).digest('hex')}`;
export function parseRpcHealth(raw:string|null){
  if(!raw)return undefined;
  const r=JSON.parse(raw) as RpcHealthRecord;
  if(!r||r.version!==1||!Number.isSafeInteger(r.until)||r.until<0||
    !Number.isSafeInteger(r.failures)||r.failures<0||!Number.isInteger(r.step)||r.step< -1||r.step>4||
    !['network','access','rate'].includes(r.kind))throw Error('RPC_HEALTH_RECORD_INVALID');
  return {version:1 as const,until:r.until,failures:r.failures,step:r.step,kind:r.kind};
}
export type RpcFailure={retry:boolean;limited?:boolean;retryAfter?:string;unsupportedOverride?:boolean;unavailable?:boolean};
const isolation=[30000,60000,300000,900000,1800000];
const rateDelay=(value:string|undefined,fallback:number)=>{
  const seconds=value?.trim()&&/^\d+(?:\.\d+)?$/.test(value.trim())?Number(value):NaN;
  const date=value&&/^[A-Za-z]{3}, /.test(value)?Date.parse(value):NaN;
  return Number.isFinite(seconds)?Math.max(1000,seconds*1000):Number.isFinite(date)?Math.max(1000,date-Date.now()):fallback;
};

/** One state per endpoint, shared by depth/fast/full quotes. Probes never use a business slot. */
export class RpcNodeHealth {
  mode:'healthy'|'cooldown'|'isolated'|'probation'='healthy';
  until=0;
  epoch=0;
  private failures=0;
  private step=-1;
  private kind:RpcHealthRecord['kind']='network';
  private passed=0;
  private warmed=0;
  private block:bigint|undefined;
  private timer:ReturnType<typeof setTimeout>|undefined;
  private checking:Promise<void>|undefined;
  private controller:AbortController|undefined;
  private closed=false;
  private writing=Promise.resolve();
  constructor(readonly key:string,private chainId:number,private node:number,
    private probe:(signal:AbortSignal,previous?:bigint)=>Promise<bigint>,private report:Reporter,
    private store?:RpcHealthStore){}
  available(active:number){return !this.closed&&this.mode!=='isolated'&&this.until<=Date.now()&&(this.mode!=='probation'||active===0);}
  private log(code:string,reason:string){this.report(code,{chainId:this.chainId,node:this.node,reason,cooldownMs:Math.max(0,this.until-Date.now())});}
  private persist(){
    if(!this.store)return;
    const value:RpcHealthRecord|undefined=this.mode==='healthy'?undefined:
      {version:1,until:this.until,failures:this.failures,step:this.step,kind:this.kind};
    // Preserve ordering (including recovery deletes) without blocking a quote.
    this.writing=this.writing.then(()=>this.store!.saveRpcHealth(this.key,value)).catch(()=>this.log('RPC_HEALTH_STORE_FAILED','WRITE_FAILED'));
  }
  restore(value:RpcHealthRecord|undefined){
    if(!value)return;
    this.mode='isolated';this.until=Math.max(Date.now(),value.until);this.failures=value.failures;
    this.step=value.step;this.kind=value.kind;this.epoch++;
    this.log('RPC_NODE_RESTORED','ISOLATED');this.schedule();
  }
  success(epoch:number){
    if(this.closed||epoch!==this.epoch||this.mode==='isolated')return;
    if(this.mode==='probation'&&++this.warmed<3)return;
    const changed=this.mode!=='healthy'||this.failures>0;
    this.mode='healthy';this.until=0;this.failures=0;this.step=-1;this.kind='network';
    if(changed){this.log('RPC_NODE_RECOVERED','HEALTHY');this.persist();}
  }
  failed(error:RpcFailure,epoch:number){
    if(this.closed||epoch!==this.epoch||!error.retry||error.unsupportedOverride)return;
    this.epoch++;this.failures++;
    const isolated=this.mode==='isolated'||this.mode==='probation'||error.unavailable||error.limited||this.failures>=3;
    if(isolated){
      this.mode='isolated';this.step=Math.min(this.step+1,isolation.length-1);
      this.kind=error.unavailable?'access':error.limited?'rate':this.kind;
      if(this.kind==='access')this.step=Math.max(2,this.step);
      const fallback=Math.min(1800000,5000*2**Math.min(this.failures-1,9));
      const delay=error.limited?Math.max(this.step>0?fallback:1000,rateDelay(error.retryAfter,fallback)):isolation[this.step];
      this.until=Date.now()+delay;this.passed=0;this.block=undefined;this.warmed=0;
      this.log('RPC_NODE_ISOLATED',this.kind.toUpperCase());this.schedule();
    }else{this.mode='cooldown';this.until=Date.now()+3000;}
    this.persist();
  }
  private schedule(){
    clearTimeout(this.timer);
    if(this.closed)return;
    this.timer=setTimeout(()=>{void this.check();},Math.min(2147483647,Math.max(1,this.until-Date.now())));
    this.timer.unref();
  }
  private async check(){
    if(this.closed||this.checking||this.mode!=='isolated')return;
    if(this.until>Date.now()){this.schedule();return;}
    const epoch=this.epoch,controller=this.controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(Error('RPC_PROBE_TIMEOUT')),3000);timeout.unref();
    this.log('RPC_NODE_PROBE_STARTED','PROBE');
    this.checking=(async()=>{
      try{
        const block=await this.probe(controller.signal,this.block);
        if(this.closed||epoch!==this.epoch)return;
        this.block=block;this.passed++;
        if(this.passed<2){this.until=Date.now()+30000;this.persist();this.schedule();}
        else{this.mode='probation';this.until=0;this.epoch++;this.log('RPC_NODE_PROBATION','PROBE_PASSED');this.persist();}
      }catch(error){
        if(!this.closed&&epoch===this.epoch){
          const message=error instanceof Error?error.message:'';
          const reason=['RPC_PROBE_TIMEOUT','RPC_PROBE_WRONG_CHAIN','RPC_PROBE_INVALID_BLOCK','RPC_PROBE_STALE_BLOCK','RPC_PROBE_OVERRIDE_FAILED'].includes(message)?message:failureDetails(error).details.reason;
          this.report('RPC_NODE_PROBE_FAILED',{...failureDetails(error).details,reason,chainId:this.chainId,node:this.node});
          this.failed({...rpcFailure(error,false),retry:true},epoch);
        }
      }finally{clearTimeout(timeout);this.controller=undefined;}
    })();
    await this.checking;this.checking=undefined;
  }
  async close(){this.closed=true;clearTimeout(this.timer);this.controller?.abort(Error('RPC_POOL_CLOSED'));await this.checking;await this.writing;}
}

export function rpcFailure(error:unknown,override:boolean):RpcFailure {
  let network=false;
  for(let e=error as {status?:number;code?:number;name?:string;message?:string;retryAfter?:string;cause?:unknown},i=0;e&&i<10;e=e.cause as typeof e,i++){
    if(e.status!==undefined)return {retry:[401,403,404,408,429].includes(e.status)||e.status>=500,
      limited:e.status===429,retryAfter:e.retryAfter,unavailable:[401,403,404].includes(e.status)};
    const message=e.message??'';
    if(/execution reverted/i.test(message)||e.code===3)return {retry:false};
    if(/\b(api[ -]?key|project|account|subscription|endpoint)\b.{0,40}\b(disabled|suspended|deactivated|unauthorized|not found)\b|\b(invalid|revoked|disabled) api[ -]?key\b/i.test(message))return {retry:true,unavailable:true};
    if(e.code===429||e.code===-32005||/rate limit|too many requests|request limit|compute units.*exceed/i.test(message))return {retry:true,limited:true};
    if(override&&/state.?override.*(support|invalid|allow)|too many arguments|at most 2 arguments|expected.{0,12}2 (arguments|parameters)/i.test(message))return {retry:true,unsupportedOverride:true};
    if(/header not found|unknown block|missing trie|temporarily unavailable|timeout|timed out/i.test(message))return {retry:true};
    if(e.code!==undefined&&[-32600,-32601,-32602].includes(e.code))return {retry:false};
    if(e.name==='HttpRequestError'||e.name==='TimeoutError')network=true;
  }
  return {retry:network};
}

export const RPC_PROBE_TARGET='0x1111111111111111111111111111111111111234';
export const RPC_PROBE_CODE='0x602a60005260206000f3';
export const RPC_PROBE_RESULT='0x'+'2a'.padStart(64,'0');
export async function checkRpcRecovery(chainId:number,request:(args:{method:string;params?:unknown[]})=>Promise<unknown>,previous?:bigint){
  if(Number(await request({method:'eth_chainId'}))!==chainId)throw Error('RPC_PROBE_WRONG_CHAIN');
  const block=await request({method:'eth_getBlockByNumber',params:['latest',false]}) as {number?:unknown;timestamp?:unknown}|null;
  if(!block||typeof block.number!=='string'||!/^0x[0-9a-f]+$/i.test(block.number)||typeof block.timestamp!=='string'||!/^0x[0-9a-f]+$/i.test(block.timestamp))throw Error('RPC_PROBE_INVALID_BLOCK');
  const number=BigInt(block.number),age=Date.now()/1000-Number(BigInt(block.timestamp));
  if(age>180||age< -60||previous!==undefined&&number<=previous)throw Error('RPC_PROBE_STALE_BLOCK');
  const result=await request({method:'eth_call',params:[{to:RPC_PROBE_TARGET,from:'0x0000000000000000000000000000000000000001'},'latest',
    {[RPC_PROBE_TARGET]:{code:RPC_PROBE_CODE}}]});
  if(result!==RPC_PROBE_RESULT)throw Error('RPC_PROBE_OVERRIDE_FAILED');
  return number;
}
