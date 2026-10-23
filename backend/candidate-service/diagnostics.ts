/** Log only classifications and numeric metadata, never provider messages, URLs or calldata. */
export interface FailureDetails {
  reason: string; status?: number; rpcCode?: number;
  requestId?: string; chainId?: number; source?: string; node?: number; stage?: string;
  groups?: number; nodes?: number; bytes?: number; recovery?: string;
}
export type Reporter = (code: string, details?: FailureDetails) => void;
export function failureDetails(error: unknown) {
  let status:number|undefined,rpcCode:number|undefined,retryAfterMs:number|undefined;
  let cancelled=false,timeout=false,gas=false,revert=false,data=false,network=false,limited=false,address=false,unavailable=false,encoding=false,incomplete=false;
  for(let e=error as Record<string,unknown>|undefined,i=0;e&&i<10;e=e.cause as typeof e,i++){
    const message=[e.shortMessage,e.details,e.message].filter(v=>typeof v==='string').map(v=>(v as string).slice(0,512)).join(' ');
    if(typeof e.status==='number'&&e.status>=100&&e.status<=599)status=e.status;
    if(typeof e.upstreamStatus==='number'&&e.upstreamStatus>=100&&e.upstreamStatus<=599)status=e.upstreamStatus;
    if(typeof e.code==='number'&&Number.isSafeInteger(e.code))rpcCode=e.code;
    // A pool-level retry time takes precedence over the last failed node's time.
    if(retryAfterMs===undefined&&typeof e.retryAfter==='string'){
      const seconds=e.retryAfter.trim()?Number(e.retryAfter):NaN,date=Date.parse(e.retryAfter);
      if(Number.isFinite(seconds))retryAfterMs=Math.max(1000,seconds*1000);
      else if(Number.isFinite(date))retryAfterMs=Math.max(1000,date-Date.now());
    }
    cancelled ||= e.name==='AbortError'||/^(COMPUTE_CANCELLED|SOURCE_CANCELLED)$/.test(String(e.message));
    timeout ||= e.name==='TimeoutError'||/timeout|timed out|DEADLINE_EXCEEDED/i.test(message);
    gas ||= /out of gas|gas required exceeds|gas limit exceeded/i.test(message);
    revert ||= e.code===3||/execution reverted/i.test(message);
    data ||= typeof e.data==='string'&&/^0x[0-9a-f]{8,}$/i.test(e.data);
    limited ||= e.code===429||e.code===-32005||/rate limit|too many requests|compute units.*exceed/i.test(message);
    unavailable ||= e.message==='RPC_NODES_UNAVAILABLE';
    incomplete ||= e.message==='QUOTE_BATCH_INCOMPLETE';
    network ||= e.name==='HttpRequestError'||/ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed|socket hang up|header not found|unknown block|missing trie|temporarily unavailable/i.test(message);
    address ||= e.name==='InvalidAddressError';
    encoding ||= typeof e.name==='string'&&/^Abi.*Error$/.test(e.name);
  }
  limited ||= status===429;
  const reason=gas?'EVM_OUT_OF_GAS':incomplete?'QUOTE_BATCH_INCOMPLETE':revert?'EVM_REVERT':address?'INVALID_ADDRESS':encoding?'ABI_ENCODING_ERROR':
    limited?'RATE_LIMITED':timeout?'TIMEOUT':cancelled?'CANCELLED':unavailable?'RPC_NODES_UNAVAILABLE':
    status!==undefined?'HTTP_ERROR':network?'NETWORK_ERROR':'UNCLASSIFIED';
  return {details:{reason,...(status===undefined?{}:{status}),...(rpcCode===undefined?{}:{rpcCode})},
    cancelled:reason==='CANCELLED',timeout:reason==='TIMEOUT',split:gas||incomplete||revert&&!data,
    retry:!revert&&!gas&&!address&&!encoding&&(limited||timeout||network||unavailable||status!==undefined&&(status===408||status>=500)),
    retryAfterMs:retryAfterMs??(limited||unavailable?5000:250)};
}
export function reportFailure(report:Reporter,code:string,error:unknown,context:Omit<FailureDetails,'reason'>={}){
  report(code,{...context,...failureDetails(error).details});
}
export const logReport:Reporter=(code,details)=>console.error(details?JSON.stringify({code,...details}):code);
