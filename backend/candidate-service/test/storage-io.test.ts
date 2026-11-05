import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {StorageOperations} from '../storage-io';
import {createServer,type Socket} from 'node:net';
import {once} from 'node:events';
import {createClient} from 'redis';
import {MysqlRedisPoolStore} from '../storage';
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

test('silent Redis replies are terminated together and a single reconnection serves subsequent reads',async()=>{
  let blocked=true,connections=0,reads=0;const sockets=new Set<Socket>(),reports:string[]=[];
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
        else socket.write('+OK\r\n');
        if(!buffered.length)return;
      }
    });
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const redis=createClient({RESP:2,socket:{host:'127.0.0.1',port:address.port,connectTimeout:200},disableOfflineQueue:true});
  redis.on('error',()=>{});await redis.connect();
  const store=new (MysqlRedisPoolStore as any)({end:async()=>{}},redis,(code:string)=>reports.push(code)) as MysqlRedisPoolStore;
  (store as any).operations=new StorageOperations(100);
  try{
    const results=Promise.allSettled(Array.from({length:8},(_,i)=>store.candidates(String(i))));
    for(let i=0;i<50&&reads<8;i++)await new Promise(r=>setTimeout(r,1));
    assert.equal(reads,8);blocked=false;
    assert.ok((await results).every(r=>r.status==='rejected'));
    for(let i=0;i<100&&(!redis.isReady||store.activity().redisReconnecting);i++)await new Promise(r=>setTimeout(r,5));
    assert.equal(await store.candidates('recovered'),undefined);
    assert.equal(connections,2);assert.equal(reports.filter(c=>c==='REDIS_OPERATION_TIMEOUT').length,1);
    assert.equal(store.activity().redis,0);assert.equal(sockets.size,1);
  }finally{await store.close();for(const socket of sockets)socket.destroy();await new Promise<void>(r=>server.close(()=>r()));}
});
