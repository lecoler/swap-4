import type { Pool,PoolConnection } from 'mysql2/promise';
import type { Duplex } from 'node:stream';

export const STORAGE_TIMEOUT_MS=3000;
export const MYSQL_STATEMENT_LIMIT=128;
type OperationKind='mysqlAcquire'|'mysql'|'redis';
/** Deadlines own transport cleanup too; racing a promise alone leaves commands retained. */
export class StorageOperations {
  private pending=new Set<{kind:OperationKind;at:number}>();
  private acquiring=new Set<{at:number}>();
  private timeouts={mysqlAcquire:0,mysql:0,redis:0};
  constructor(private timeoutMs=STORAGE_TIMEOUT_MS){}
  activity(now=Date.now()){
    const active={mysqlAcquire:0,mysql:0,redis:0};let oldestMs=0;
    for(const row of this.pending){active[row.kind]++;oldestMs=Math.max(oldestMs,now-row.at);}
    let oldestAcquireMs=0;for(const row of this.acquiring)oldestAcquireMs=Math.max(oldestAcquireMs,now-row.at);
    return {...active,oldestMs,mysqlWaiting:this.acquiring.size,oldestAcquireMs,
      mysqlTimeouts:this.timeouts.mysql,mysqlAcquireTimeouts:this.timeouts.mysqlAcquire,redisTimeouts:this.timeouts.redis};
  }
  async run<T>(kind:OperationKind,operation:()=>Promise<T>,cancel:()=>void):Promise<T>{
    const row={kind,at:Date.now()};this.pending.add(row);
    let timer:ReturnType<typeof setTimeout>;
    const timeout=new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>{
        this.timeouts[kind]++;
        // Reject first so a transport's cancellation error cannot hide the timeout.
        reject(Error(`STORAGE_${kind.toUpperCase()}_TIMEOUT`));cancel();
      },this.timeoutMs);
    });
    try{return await Promise.race([Promise.resolve().then(operation),timeout]);}
    finally{clearTimeout(timer!);this.pending.delete(row);}
  }
  async mysql<T>(pool:Pool,operation:(connection:PoolConnection)=>Promise<T>,transaction=false):Promise<T>{
    let expired=false;
    const connection=await this.run('mysqlAcquire',()=>{
      const row={at:Date.now()};this.acquiring.add(row);
      return pool.getConnection().then(c=>{
      // mysql2 cannot cancel an already queued acquisition. Never execute a late
      // request; return its connection immediately to the existing bounded pool.
      if(expired){c.release();throw Error('STORAGE_MYSQLACQUIRE_TIMEOUT');}return c;
      }).finally(()=>this.acquiring.delete(row));
    },()=>{expired=true;});
    let destroyed=false;
    try{
      return await this.run('mysql',async()=>{
        if(transaction)await connection.beginTransaction();
        try{
          const value=await operation(connection);
          if(destroyed)throw Error('STORAGE_MYSQL_TIMEOUT');
          if(transaction)await connection.commit();
          return value;
        }catch(error){if(transaction&&!destroyed)await connection.rollback();throw error;}
      },()=>{
        destroyed=true;
        // mysql2's destroy() removes a pooled connection but uses stream.end().
        // Also destroy the socket so a silent peer cannot retain a half-open call.
        const transport=(connection.connection as unknown as {stream:Duplex}).stream;
        connection.destroy();transport.destroy();
      });
    }finally{if(!destroyed)connection.release();}
  }
}
