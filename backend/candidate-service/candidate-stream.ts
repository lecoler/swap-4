import { Readable } from 'node:stream';
import { setImmediate as yieldToIO } from 'node:timers/promises';
import { stringifyCandidates,type CandidateStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';
import { candidateWireEncoder } from '../../src/ecosystems/evm/domains/swap-aggregator/candidate-wire';
import type { QuoteStreamEvent } from '../../src/ecosystems/evm/domains/swap-aggregator/quote-wire';

// The current CDN retains the last ~4 KiB until the next origin write. Keep the
// completed NDJSON line before that tail; JSON whitespace carries no event or
// state. The next line may start with it, which existing clients already accept.
const deliveryTail=' '.repeat(4096);
/** A single publisher awaits demand; another client's stream never shares this buffer. */
export class CandidateStream extends Readable {
  private encode=candidateWireEncoder();
  private demand?:{resolve():void;reject(error:Error):void;timer:ReturnType<typeof setTimeout>};
  constructor(private signal:AbortSignal,private waitMs=5000,private maxBytes=16*1024*1024,private compact=false){
    super({highWaterMark:64*1024});
    signal.addEventListener('abort',this.cancel,{once:true});
    this.once('close',()=>signal.removeEventListener('abort',this.cancel));
  }
  private cancel=()=>this.destroy(Error('CANDIDATE_STREAM_CANCELLED'));
  _read(){
    const waiting=this.demand;this.demand=undefined;
    if(waiting){clearTimeout(waiting.timer);waiting.resolve();}
  }
  _destroy(error:Error|null,callback:(error?:Error|null)=>void){
    const waiting=this.demand;this.demand=undefined;
    if(waiting){clearTimeout(waiting.timer);waiting.reject(error??Error('CANDIDATE_STREAM_CLOSED'));}
    callback(error);
  }
  async send(event:CandidateStreamEvent | QuoteStreamEvent){
    if(this.destroyed||this.signal.aborted)throw Error('CANDIDATE_STREAM_CLOSED');
    const quoteEvent=event.type==='quote'||event.type==='history'||event.type==='error'||'sourcesComplete' in event;
    const flush=event.type==='candidates'||event.type==='quote'||event.type==='history';
    const line=(quoteEvent?JSON.stringify(event):this.compact?JSON.stringify(this.encode(event as CandidateStreamEvent)):stringifyCandidates(event))+'\n'+(flush?deliveryTail:'');
    if(this.readableLength+Buffer.byteLength(line)>this.maxBytes){
      const error=Error('CANDIDATE_STREAM_TOO_LARGE');this.destroy(error);throw error;
    }
    if(!this.push(line))await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>this.destroy(Error('SLOW_STREAM_CONSUMER')),this.waitMs);
      this.demand={resolve,reject,timer};
    });
    // Resolved Promises keep draining microtasks; let the HTTP socket flush.
    if(flush)await yieldToIO();
  }
}
