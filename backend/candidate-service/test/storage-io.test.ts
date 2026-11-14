import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {StorageOperations} from '../storage-io';
import {createServer,type Socket} from 'node:net';
import {once} from 'node:events';
import {createClient} from 'redis';
import {RedisChannel,StorageProcessing} from '../redis-io';
import {failureDetails} from '../diagnostics';
const tick=()=>new Promise<void>(r=>setImmediate(r));

test('SQL deadline destroys the socket and releases operation tracking, never committing a late transaction',async()=>{
  const io=new StorageOperations(25),socket=new PassThrough();let finish!:()=>void,destroyed=0,released=0,commits=0,rollbacks=0;
  const connection={connection:{stream:socket},destroy(){destroyed++;},release(){released++;},
    beginTransaction:async()=>{},commit:async()=>{commits++;},rollback:async()=>{rollbacks++;}};
  await assert.rejects(io.mysql({getConnection:async()=>connection} as never,async()=>new Promise<void>(r=>finish=r),true),/MYSQL_TIMEOUT/);
  assert.equal(socket.destroyed,true);assert.equal(destroyed,1);assert.equal(released,0);assert.equal(io.activity().mysql,0);
  finish();await tick();assert.equal(commits,0);assert.equal(rollbacks,0);
});

test('a timed-out acquisition releases a late connection without sending SQL; normal transaction failure rolls back',async()=>{
  const io=new StorageOperations(20);let acquire!:(v:any)=>void,released=0,queries=0;
  await assert.rejects(io.mysql({getConnection:()=>new Promise(r=>acquire=r)} as never,async()=>{queries++;}),/MYSQLACQUIRE_TIMEOUT/);
  assert.equal(io.activity().mysqlWaiting,1);
  acquire({release(){released++;}});await tick();
  assert.equal(released,1);assert.equal(queries,0);assert.equal(io.activity().mysqlWaiting,0);
  let rollback=0,commit=0;
  const c={beginTransaction:async()=>{},commit:async()=>{commit++;},rollback:async()=>{rollback++;},release(){released++;}};
  await assert.rejects(io.mysql({getConnection:async()=>c} as never,async()=>{throw Error('QUERY_FAILED');},true),/QUERY_FAILED/);
  assert.equal(rollback,1);assert.equal(commit,0);assert.equal(released,2);
});

test('a write timeout flushes only writes; in-flight pool/history reads complete and reconnect never replays writes',async()=>{
  let blocked=true,connections=0,reads=0;const readSockets:Socket[]=[],sockets=new Set<Socket>(),reports:{code:string;details?:any}[]=[];
  const server=createServer(socket=>{
    connections++;sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
    let buffered=Buffer.alloc(0);
    socket.on('data',chunk=>{
      buffered=Buffer.concat([buffered,chunk]);
      for(;;){
        const first=buffered.indexOf('\r\n');if(first<0)return;
        const count=Number(buffered.subarray(1,first).toString());let offset=first+2;const parts:string[]=[];
        for(let i=0;i<count;i++){
          const end=buffered.indexOf('\r\n',offset);if(end<0)return;
          const size=Number(buffered.subarray(offset+1,end).toString());
          if(buffered.length<end+2+size+2)return;
          parts.push(buffered.subarray(end+2,end+2+size).toString());offset=end+2+size+2;
        }
        buffered=buffered.subarray(offset);
        if(parts[0]==='GET'){reads++;if(!blocked)socket.write('$-1\r\n');}
        else if(parts[0]==='MGET')readSockets.push(socket);
        else socket.write('+OK\r\n');
        if(!buffered.length)return;
      }
    });
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const redis=createClient({RESP:2,socket:{host:'127.0.0.1',port:address.port,connectTimeout:200},disableOfflineQueue:true});
  redis.on('error',()=>{});await redis.connect();
  const history=redis.duplicate();history.on('error',()=>{});await history.connect();
  const read=redis.duplicate();read.on('error',()=>{});await read.connect();
  const report=(code:string,details?:any)=>reports.push({code,details});
  const bulk=new RedisChannel('bulk-write',redis,new StorageOperations(100),report);
  const light=new RedisChannel('history',history,new StorageOperations(1000),report);
  const reader=new RedisChannel('bulk-read',read,new StorageOperations(1000),report);
  try{
    const results=Promise.allSettled(Array.from({length:8},(_,i)=>bulk.run('candidates',1,()=>redis.get(String(i)))));
    const historical=light.run('history',2,()=>history.mGet(['direct','derived']));
    const states=reader.run('state',2,()=>read.mGet(['pool1','pool2']));
    for(let i=0;i<50&&reads<8;i++)await new Promise(r=>setTimeout(r,1));
    assert.equal(reads,8);blocked=false;
    const rejected=await results;assert.ok(rejected.every(r=>r.status==='rejected'));
    assert.ok(rejected.some(r=>r.status==='rejected'&&failureDetails(r.reason).details.reason==='TIMEOUT'));
    assert.ok(rejected.some(r=>r.status==='rejected'&&failureDetails(r.reason).details.reason==='REDIS_CONNECTION_RESET'));
    assert.equal(readSockets.length,2);for(const socket of readSockets)socket.write('*2\r\n$-1\r\n$-1\r\n');
    assert.deepEqual(await historical,[null,null]);assert.equal(history.isReady,true);
    assert.deepEqual(await states,[null,null]);assert.equal(read.isReady,true);
    for(let i=0;i<100&&(!redis.isReady||bulk.activity().reconnecting);i++)await new Promise(r=>setTimeout(r,5));
    assert.equal(await bulk.run('candidates',1,()=>redis.get('recovered')),null);
    assert.equal(connections,4);assert.equal(reads,9,'timed-out commands are never replayed');
    assert.equal(reports.filter(c=>c.code==='REDIS_OPERATION_TIMEOUT').length,1);
    assert.ok(reports.filter(c=>c.code==='REDIS_OPERATION_FAILED').every(c=>c.details.lane==='bulk-write'));
    assert.equal(bulk.activity().pending,0);assert.equal(light.activity().pending,0);assert.equal(reader.activity().pending,0);assert.equal(sockets.size,3);
  }finally{bulk.close();light.close();reader.close();for(const socket of sockets)socket.destroy();await new Promise<void>(r=>server.close(()=>r()));}
});

test('offline Redis calls fail without dispatch, and diagnostics never include keys or error text',async()=>{
 const rows:unknown[]=[];let sent=0;
 const client={isReady:false,isOpen:true} as any,channel=new RedisChannel('history',client,new StorageOperations(),(code,details)=>rows.push({code,details}));
 await assert.rejects(channel.run('history',2,async()=>{sent++;throw Error('SECRET_URL');}),/REDIS_RECONNECTING/);
 assert.equal(sent,0);assert.equal(channel.activity().pending,0);assert.doesNotMatch(JSON.stringify(rows),/SECRET_URL/);
});

test('large synchronous batches yield to I/O without dropping or reordering records',async()=>{
 const cpu=new StorageProcessing(),input=Array.from({length:512},(_,i)=>i);let ioRan=false;
 setImmediate(()=>{ioRan=true;});
 const output=await cpu.map('state-decode',input,value=>{
  const until=performance.now()+.05;while(performance.now()<until){}return value*2;
 });
 assert.equal(ioRan,true);assert.deepEqual(output,input.map(x=>x*2));assert.ok(cpu.activity()['state-decode'].yields>0);
});

test('small batches of large records yield by time and report a single-item cost',async()=>{
 const cpu=new StorageProcessing();let ioRan=false;setImmediate(()=>{ioRan=true;});
 const rows=await cpu.map('index-encode',[1,2,3],value=>{const until=performance.now()+5;while(performance.now()<until){}return value;});
 assert.equal(ioRan,true);assert.deepEqual(rows,[1,2,3]);
 assert.ok(cpu.activity()['index-encode'].maxItemMs>=5);assert.ok(cpu.activity()['index-encode'].yields>=2);
});
