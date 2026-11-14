// Read-only operational audit. Never read environment/configuration contents or dump raw logs.
import {ssh} from './deploy-service.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const option=(name)=>process.argv.find(a=>a.startsWith(`--${name}=`))?.slice(name.length+3);
const since=option('since'),output=option('output');
if(!since||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(since))throw Error('需要 --since=<带时区的 ISO 时间>');
const destination=output?path.resolve(root,output):undefined;
if(destination&&(!destination.startsWith(path.join(root,'.tmp')+path.sep)||!destination.endsWith('.json')))throw Error('报告仅写入项目 .tmp 下的 JSON 文件');
const quoteReport=option('quote-report'),requestIds=[];
if(quoteReport){
 const file=path.resolve(root,quoteReport);
 if(!file.startsWith(path.join(root,'.tmp')+path.sep)||!file.endsWith('.json')||path.basename(file).toLowerCase().includes('.env'))throw Error('仅接受 .tmp 下的公开报价验收 JSON 报告');
 const report=JSON.parse(await readFile(file,'utf8'));
 for(const row of report.results??[]){
  const id=row.requestId;if(typeof id!=='string')continue;
  requestIds.push(/^(?:0x[\da-f]{64}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.test(id)?id:'hash:'+createHash('sha256').update(id).digest('hex').slice(0,24));
 }
}

const app=String.raw`
import json,subprocess,datetime,collections,gzip,base64,re
since=${JSON.stringify(since)}
request_ids=set(json.loads(${JSON.stringify(JSON.stringify(requestIds))}))
request_events=[]
now=datetime.datetime.now(datetime.timezone.utc)
local_since=datetime.datetime.fromisoformat(since.replace('Z','+00:00')).astimezone().strftime('%Y-%m-%d %H:%M:%S')
raw=subprocess.check_output(['journalctl','-u','muskswap-candidate','--since',local_since,'--no-pager','--all','-o','json','--output-fields=MESSAGE,__REALTIME_TIMESTAMP'],text=True)
samples=[];errors=collections.Counter();quotes=collections.Counter();first=[];pending={};overlaps=0
worker_lifecycle={'ready':[],'exits':[],'poolFailures':[]}
top='pid rssBytes heapUsedBytes heapTotalBytes heapLimitBytes externalBytes arrayBufferBytes activeQuotes computeWorkers computeRunning computeQueued computeOldestMs majorGcCount majorGcDurationMs lastMajorGcSampleAt lastMajorGcHeapUsedBytes eventLoopDelayP95Ms eventLoopDelayMaxMs eventLoopUtilization'.split()
heap='at heapUsedBytes heapTotalBytes heapLimitBytes externalBytes arrayBufferBytes majorGcCount majorGcDurationMs lastMajorGcSampleAt lastMajorGcHeapUsedBytes'.split()
def numbers(v,keys):return {k:v[k] for k in keys if k in v and (v[k] is None or isinstance(v[k],(int,float)))}
resource_keys={
 'discovery':'results pages pairs missingKeys jobs listeners oldestJobMs',
 'work':'sharedJobs oldestMs rpcRunning rpcQueued',
 'storage':'mysqlAcquire mysql redis oldestMs mysqlWaiting oldestAcquireMs mysqlTimeouts mysqlAcquireTimeouts redisTimeouts writtenIdentities redisReconnecting',
 'subgraph':'queued running pending cooldownKeys'
}
for line in raw.splitlines():
 j=json.loads(line);msg=j.get('MESSAGE','')
 if not isinstance(msg,str):continue
 try:e=json.loads(msg)
 except (ValueError,TypeError):
  if 'heap out of memory' in msg:errors['HEAP_OUT_OF_MEMORY']+=1
  elif msg=='COMPUTE_POOL_FAILED':worker_lifecycle['poolFailures'].append({'at':datetime.datetime.fromtimestamp(int(j['__REALTIME_TIMESTAMP'])/1e6,datetime.timezone.utc).isoformat(),'reason':'LEGACY_UNCLASSIFIED'})
  elif msg in ['POOL_WRITE_FAILED','POOL_WRITE_QUEUE_FULL','HISTORY_WRITE_UNAVAILABLE','REDIS_CONNECTION','REDIS_OPERATION_TIMEOUT','REDIS_RECONNECT_FAILED']:errors[msg]+=1
  continue
 if not isinstance(e,dict):continue
 code=e.get('code','');at=int(j['__REALTIME_TIMESTAMP'])/1e6
 if e.get('requestId') in request_ids and isinstance(code,str) and re.fullmatch(r'[A-Za-z0-9_:.-]{1,100}',code):
  row={'code':code,'requestId':e['requestId'],**numbers(e,'elapsedMs firstQuoteMs rpcMs preparationMs batchId attempt groups nodes probes cacheHits fullChecks'.split())}
  for key in ['reason','recovery']:
   if isinstance(e.get(key),str) and re.fullmatch(r'[A-Z0-9_:-]{1,80}',e[key]):row[key]=e[key]
  for key in ['hasQuote','sourcesComplete','evaluationComplete']:
   if isinstance(e.get(key),bool):row[key]=e[key]
  request_events.append(row)
 if code in ['COMPUTE_WORKER_EXIT','COMPUTE_WORKER_READY','COMPUTE_POOL_FAILED']:
  row={'at':datetime.datetime.fromtimestamp(at,datetime.timezone.utc).isoformat(),**numbers(e,'exitCode threadId workerSlot consecutiveFailures workers running queued taskId chainId elapsedMs dispatchWaitMs runMs cancelWaitMs pools heapUsedBytes heapLimitBytes memorySampleAgeMs'.split())}
  allowed={
   'reason':'CANCELLED TIMEOUT SHUTDOWN OUT_OF_MEMORY BOOT_FAILED UNCAUGHT_EXCEPTION UNEXPECTED_EXIT READY ALL_WORKERS_UNRECOVERABLE',
   'errorCode':'ERR_WORKER_OUT_OF_MEMORY ERR_MODULE_NOT_FOUND MODULE_NOT_FOUND ERR_WORKER_UNSUPPORTED_OPERATION WORKER_ERROR',
   'errorName':'Error TypeError RangeError ReferenceError SyntaxError URIError EvalError',
   'recovery':'NONE REPLACE_WORKER ISOLATE_SLOT CLOSE_POOL','stage':'scope groups prepare'}
  for key,values in allowed.items():
   if e.get(key) in values.split():row[key]=e[key]
  worker_lifecycle['exits' if code=='COMPUTE_WORKER_EXIT' else 'ready' if code=='COMPUTE_WORKER_READY' else 'poolFailures'].append(row)
 if code=='RUNTIME_MEMORY':
  row={'at':datetime.datetime.fromtimestamp(at,datetime.timezone.utc).isoformat(),**numbers(e,top)}
  row['workerMemory']=[{'threadId':w.get('threadId'),**numbers(w.get('sample',{}),heap)} for w in e.get('workerMemory',[])]
  r=e.get('resources',{});row['resources']={k:numbers(r.get(k,{}),keys.split()) for k,keys in resource_keys.items()}
  row['resources']['services']=[{**numbers(v,'poolRows candidateEntries historyEntries scopes persisted pendingWrites inFlightWrites writing historyWrites'.split()),'depth':numbers(v.get('depth',{}),'records identities negatives pending oldestMs'.split()),
   'cpuStages':{k:numbers(v.get('cpuStages',{}).get(k,{}),'calls totalMs maxMs'.split()) for k in ['scope-key','candidate-key','state-keys']}} for v in r.get('services',[])]
  storage=r.get('storage',{})
  stages=['adjacency','state','state-fill','index-fill','index-invalidate','candidates','candidates-write','history','history-write','rpc-health','rpc-health-write']
  row['resources']['storage']['redisChannels']={lane:{**numbers(storage.get('redisChannels',{}).get(lane,{}),'pending reconnecting ready'.split()),
   'operations':{stage:numbers(storage.get('redisChannels',{}).get(lane,{}).get('operations',{}).get(stage,{}),'calls failures maxMs dispatchWaitMaxMs maxKeys'.split()) for stage in stages}} for lane in ['bulk','bulk-read','bulk-write','history']}
  row['resources']['storage']['cacheFills']=numbers(storage.get('cacheFills',{}),'pending completed failed maxMs'.split())
  row['resources']['storage']['sharedReads']={k:numbers(storage.get('sharedReads',{}).get(k,{}),'pending joined'.split()) for k in ['adjacency','directory','state','sqlState','history','candidates']}
  row['resources']['storage']['processing']={k:numbers(storage.get('processing',{}).get(k,{}),'calls items cpuMs maxSliceMs maxItemMs elapsedMaxMs yields'.split()) for k in ['adjacency-decode','adjacency-merge','state-decode','state-encode','index-group','index-encode','candidates-encode','candidates-decode']}
  samples.append(row)
 if code=='QUOTE_STREAM_FINISHED':
  quotes['finished']+=1;quotes['hasQuote' if e.get('hasQuote') else 'noQuote']+=1
  if isinstance(e.get('firstQuoteMs'),(int,float)):first.append(e['firstQuoteMs'])
 key=(e.get('source'),e.get('requestKey'))
 if key[1] and code=='UPSTREAM_REQUEST_STARTED':
  if key in pending:overlaps+=1
  pending[key]=at
 elif key[1] and (code=='UPSTREAM_REQUEST_SUCCEEDED' or code.startswith(('UPSTREAM_HTTP_ERROR:','UPSTREAM_API_ERROR:','UPSTREAM_REQUEST_TIMEOUT:','UPSTREAM_REQUEST_FAILED:'))):pending.pop(key,None)
 if code in ['POOL_WRITE_FAILED','POOL_WRITE_QUEUE_FULL','HISTORY_WRITE_UNAVAILABLE','REDIS_CONNECTION','REDIS_OPERATION_TIMEOUT','REDIS_RECONNECT_FAILED']:errors[code]+=1
state={}
for line in subprocess.check_output(['systemctl','show','muskswap-candidate','--property=MainPID,NRestarts,MemoryCurrent,MemoryMax,ActiveState,ActiveEnterTimestamp'],text=True).splitlines():
 k,_,v=line.partition('=');state[k]=int(v) if v.isdigit() else v
first.sort()
result={'since':since,'at':now.isoformat(),'service':state,'samples':samples,'storageErrors':errors,'quotes':quotes,'workerLifecycle':worker_lifecycle,
 'requestEvents':request_events,
 'firstQuoteMs':{'count':len(first),'p50':first[(len(first)-1)//2],'p95':first[int((len(first)-1)*.95)]} if first else {},
 'sourceOverlaps':overlaps,'unfinishedSources':len(pending),'oldestSourceMs':max([0]+[round((now.timestamp()-t)*1000) for t in pending.values()])}
print(base64.b64encode(gzip.compress(json.dumps(result).encode())).decode())
`;
const data=String.raw`
import subprocess,json,datetime
args=['/opt/muskswap-mysql/mysql-8.0.37/bin/mysql','--defaults-extra-file=/etc/muskswap-data/root.cnf','--protocol=SOCKET','--socket=/run/muskswap-mysql/mysql.sock','-uroot','--batch','--skip-column-names']
queries={
 'preparedPerConnection':"SELECT COUNT(*) FROM performance_schema.prepared_statements_instances p JOIN performance_schema.threads t ON t.THREAD_ID=p.OWNER_THREAD_ID WHERE t.PROCESSLIST_USER='candidate' AND t.PROCESSLIST_HOST LIKE '192.168.0.104%' GROUP BY p.OWNER_THREAD_ID",
 'preparedServerBytes':"SELECT COALESCE(SUM(m.CURRENT_NUMBER_OF_BYTES_USED),0) FROM performance_schema.memory_summary_by_thread_by_event_name m JOIN performance_schema.threads t ON t.THREAD_ID=m.THREAD_ID WHERE t.PROCESSLIST_USER='candidate' AND t.PROCESSLIST_HOST LIKE '192.168.0.104%' AND m.EVENT_NAME='memory/sql/Prepared_statement::main_mem_root'"
}
result={'at':datetime.datetime.now(datetime.timezone.utc).isoformat()}
for name,sql in queries.items():
 r=subprocess.run(args,input=sql,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=15)
 if r.returncode:raise RuntimeError('MYSQL_AUDIT_QUERY_FAILED')
 result[name]=[int(line) for line in r.stdout.splitlines()]
print(json.dumps(result))
`;
const results=await Promise.allSettled([ssh('app','nice -n 10 python3 -',{input:app,timeout:30000}),ssh('data','nice -n 10 python3 -',{input:data,timeout:30000})]);
if(results.some(r=>r.status==='rejected'))throw Error('内存检查失败，未输出服务器原始日志');
const report={app:JSON.parse(gunzipSync(Buffer.from(results[0].value.trim(),'base64')).toString()),database:JSON.parse(results[1].value)};
if(destination)await writeFile(destination,JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,app:{...report.app,samples:report.app.samples.slice(-3),workerLifecycle:{
  ...report.app.workerLifecycle,exits:report.app.workerLifecycle.exits.slice(-10),ready:report.app.workerLifecycle.ready.slice(-10),
  exitCount:report.app.workerLifecycle.exits.length,readyCount:report.app.workerLifecycle.ready.length}}},null,2));
