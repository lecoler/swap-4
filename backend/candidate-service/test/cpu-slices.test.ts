import test from 'node:test';
import assert from 'node:assert/strict';
import {forEachSlice} from '../cpu-slices';

test('CPU slices allow ready I/O before the tail, preserve order and stop after cancellation',async()=>{
 const values=Array.from({length:256},(_,i)=>i),seen:number[]=[];let ioAt=-1;
 const io=new Promise<void>(resolve=>setImmediate(()=>{ioAt=seen.length;resolve();}));
 await forEachSlice(values,batch=>{seen.push(...batch);const end=performance.now()+5;while(performance.now()<end){/* deterministic CPU fixture */}});
 await io;assert.ok(ioAt>0&&ioAt<values.length);assert.deepEqual(seen,values);
 const controller=new AbortController();let count=0;
 await assert.rejects(forEachSlice(values,batch=>{count+=batch.length;controller.abort();},controller.signal),{name:'AbortError'});
 assert.equal(count,64);
});
