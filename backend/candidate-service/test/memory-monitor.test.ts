import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer,request } from 'node:http';
import { once } from 'node:events';
import { startMemoryMonitor,type MemorySample } from '../memory-monitor';

test('memory telemetry counts concurrent streams and releases them on completion or client cancellation',async()=>{
  const server=createServer((req,res)=>{
    res.writeHead(200);res.write('ready\n');if(req.url==='/v3/quote?finish')res.end();
  });
  const rows:MemorySample[]=[];
  const monitor=startMemoryMonitor(server,()=>({workers:2,running:1,queued:3}),s=>rows.push(s));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const open=async(path:string,method='POST')=>{
    const req=request({host:'127.0.0.1',port:address.port,path,method});req.end();
    const [res]=await once(req,'response');
    res.on('error',(error:NodeJS.ErrnoException)=>assert.equal(error.code,'ECONNRESET'));
    res.resume();return {req,res};
  };
  try{
    const a=await open('/v3/quote'),b=await open('/v3/quote?client-marker=PRIVATE_MARKER');
    assert.equal(monitor.snapshot().activeQuotes,2);
    const finished=await open('/v3/quote?finish');await once(finished.res,'end');
    assert.equal(monitor.snapshot().activeQuotes,2,'finish followed by close must decrement only once');
    const closedA=new Promise<void>(resolve=>a.res.once('close',resolve));a.req.destroy();await closedA;
    const closedB=new Promise<void>(resolve=>b.res.once('close',resolve));b.req.destroy();await closedB;
    // Client close precedes the server's close callback.
    for(let i=0;i<20&&monitor.snapshot().activeQuotes;i++)await new Promise(r=>setTimeout(r,5));
    assert.equal(monitor.snapshot().activeQuotes,0);
    const ignored=await open('/v3/quote','OPTIONS');
    assert.equal(monitor.snapshot().activeQuotes,0);ignored.req.destroy();
    const sample=monitor.snapshot();
    assert.ok(sample.heapLimitBytes>sample.heapUsedBytes);assert.ok(sample.rssBytes>0);
    assert.ok(Number.isFinite(sample.eventLoopDelayP95Ms)&&sample.eventLoopDelayP95Ms>=0);
    assert.ok(Number.isFinite(sample.eventLoopDelayMaxMs)&&sample.eventLoopDelayMaxMs>=0);
    assert.ok(sample.eventLoopUtilization>=0&&sample.eventLoopUtilization<=1);
    assert.equal(sample.computeWorkers,2);assert.equal(sample.computeRunning,1);assert.equal(sample.computeQueued,3);
    assert.equal(JSON.stringify([...rows,sample]).includes('PRIVATE_MARKER'),false);
  }finally{
    monitor.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
  }
  assert.deepEqual(rows.map(r=>r.reason),['STARTUP','SHUTDOWN']);
  assert.equal(server.listenerCount('request'),1);
});
