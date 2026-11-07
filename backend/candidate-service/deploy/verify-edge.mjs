// Exercise the real deployment snippets in an isolated Nginx process. No .env.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const directory=fileURLToPath(new URL('./',import.meta.url)),root=path.resolve(directory,'../../..');
const nginx=process.argv[2];
if(nginx==='--upload-limits-public'||nginx==='--upload-limits-local'){
  await verifyUploadLimits(nginx==='--upload-limits-local');process.exit(0);
}
if(nginx==='--public'||nginx==='--local-tls'){
  await verifyDeployedEdge(nginx==='--local-tls');process.exit(0);
}
if(!nginx)throw Error('Usage: node backend/candidate-service/deploy/verify-edge.mjs <nginx executable>|--public|--local-tls|--upload-limits-public|--upload-limits-local');
const base=path.join(root,'.tmp/backend-candidates-validation');await mkdir(base,{recursive:true});
const run=await mkdtemp(path.join(base,'edge-')),prefix=run.replaceAll('\\','/')+'/';
for(const name of ['logs','client','proxy','temp'])await mkdir(path.join(run,name));
const acme=path.join(run,'acme','.well-known','acme-challenge');await mkdir(acme,{recursive:true});
await writeFile(path.join(acme,'edge-check'),'nginx-acme-fixture');
const results=[],held=new Set();let child;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const upstream=http.createServer((req,res)=>{
  if(req.headers['x-test-hold']==='1'){
    res.writeHead(200,{'content-type':'application/x-ndjson'});res.write('{"type":"candidates"}\n');
    held.add(res);res.once('close',()=>held.delete(res));
  }else if(req.headers['x-test-upload']==='1'){
    let receivedBytes=0;req.on('data',chunk=>{receivedBytes+=chunk.length;});
    req.on('end',()=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({receivedBytes}));});
  }else{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({path:req.url,authorization:req.headers.authorization,cookie:req.headers.cookie}));}
});
await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve));
const reserve=async()=>{const s=http.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));return s;};
const reservations=await Promise.all(Array.from({length:4},reserve)),ports=reservations.map(s=>s.address().port);
await Promise.all(reservations.map(s=>new Promise(r=>s.close(r))));
const [redirect,port,alternate,other]=ports;
for(const name of ['candidate-request-filter.conf','candidate-cors.conf','candidate-real-ip.conf','edge-maps.conf']){
  let text=(await readFile(path.join(directory,name),'utf8')).replaceAll('/etc/muskswap-candidate-edge/',prefix);
  // Use a dedicated actual loopback peer to simulate the verified CDN in isolation.
  // The production allowlist never includes this test peer.
  if(name==='candidate-real-ip.conf')text=text.replace(/^set_real_ip_from [^;]+;$/gm,'set_real_ip_from 127.0.6.1;');
  await writeFile(path.join(run,name),text);
}
const plain=text=>text.replaceAll('/etc/muskswap-candidate-edge/',prefix)
  .replaceAll('/var/lib/letsencrypt',prefix+'acme')
  .replace(/^\s*ssl_\w+ .*;\r?$/gm,'')
  .replaceAll('listen 80;',`listen 127.0.0.1:${redirect};`)
  .replaceAll('http://127.0.0.1:18066',`http://127.0.0.1:${upstream.address().port}`)
  .replaceAll('http://127.0.0.1:7878',`http://127.0.0.1:${upstream.address().port}`);
const candidate=plain(await readFile(path.join(directory,'edge-https.conf'),'utf8'))
  .replace('listen 443 ssl http2;',`listen 127.0.0.1:${port};`).replace('listen 9999 ssl http2;',`listen 127.0.0.1:${alternate};`)
  .replaceAll('/var/log/nginx/muskswap-candidate-access.log',prefix+'logs/candidate-access.log');
const fafafa=plain(await readFile(path.join(directory,'fafafa-https.conf'),'utf8'))
  .replace('listen 443 ssl http2;',`listen 127.0.0.1:${other};`)
  .replaceAll('/var/log/nginx/',prefix+'logs/');
await writeFile(path.join(run,'nginx.conf'),`${process.getuid?.()===0?'user root;\n':''}worker_processes 1;
pid nginx.pid;
error_log logs/error.log warn;
events { worker_connections 512; }
http {
  map_hash_bucket_size 64;
  client_body_temp_path client;
  proxy_temp_path proxy;
  map $http_upgrade $connection_upgrade { default upgrade; '' close; }
  include "${prefix}edge-maps.conf";
  ${candidate}
  ${fafafa}
}`);
const args=['-p',prefix,'-c',prefix+'nginx.conf'];
const command=extra=>{
  const result=spawnSync(nginx,[...args,...extra],{windowsHide:true,encoding:'utf8'});
  if(result.error||result.status!==0)throw Error(`Nginx validation failed: ${result.stderr??result.error?.message}`);
};
function request({ip='127.0.0.2',target=port,route='/v3/quote',method='POST',headers={},bodyBytes=0}={}){
  return new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',localAddress:ip,port:target,path:route,method,agent:false,
      headers:{host:target===other?'fafafa.muskswap.ai':'api.muskswap.ai',origin:'https://muskswap.ai','user-agent':'MuskSwapAcceptance',
        ...(bodyBytes?{'content-length':bodyBytes,'x-test-upload':'1'}:{}),...headers},
      signal:AbortSignal.timeout(10000)},res=>{
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));
    });req.on('error',reject);req.end(bodyBytes?Buffer.alloc(bodyBytes,0x61):undefined);
  });
}
async function check(name,runCheck){
  const started=Date.now(),details=await runCheck();results.push({name,passed:true,ms:Date.now()-started,...details});
  console.log(JSON.stringify(results.at(-1)));
}
try{
  command(['-t']);
  child=spawn(nginx,[...args,'-g','daemon off;'],{windowsHide:true,stdio:'ignore'});
  for(let i=0;;i++){
    try{if((await request({method:'OPTIONS'})).status===204)break;}
    catch{/* Startup can briefly refuse connections; the bounded loop reports failure. */}
    if(i>=30||child.exitCode!==null)throw Error('Isolated Nginx did not start');
    await pause(100);
  }
  await check('后台 100 MiB 请求体边界及报价 256 KiB 隔离',async()=>{
    const limit=100*1024*1024;
    const accepted=await request({target:other,route:'/upload-probe',bodyBytes:limit});
    assert.equal(accepted.status,200);assert.equal(JSON.parse(accepted.body).receivedBytes,limit);
    assert.equal((await request({target:other,route:'/upload-probe',bodyBytes:limit+1})).status,413);
    const quote=await request({bodyBytes:256*1024});
    assert.equal(quote.status,200);assert.equal(JSON.parse(quote.body).receivedBytes,256*1024);
    assert.equal((await request({bodyBytes:256*1024+1})).status,413);
    return {adminLimitBytes:limit,quoteLimitBytes:256*1024,exactBoundaryForwarded:true,overBoundaryRejected:true};
  });
  await check('HTTP 及 HTTPS API 站点均可提供 ACME 文件',async()=>{
    for(const target of [redirect,port,alternate]){
      const r=await request({target,route:'/.well-known/acme-challenge/edge-check',method:'GET',headers:{origin:''}});
      assert.equal(r.status,200);assert.equal(r.body,'nginx-acme-fixture');
      assert.equal((await request({target,route:'/.well-known/acme-challenge/missing',method:'GET',headers:{origin:''}})).status,404);
    }
    return {httpAndBothTlsListeners:true};
  });
  await check('生产及本地开发来源、预检与拒绝边界',async()=>{
    const origins=['https://muskswap.ai','https://www.muskswap.ai','https://muskswap.club','https://app.muskswap.club','https://www.muskswap.club',
      'https://muskx.club','https://muskswap.org',
      'http://localhost:3000','https://127.0.0.1:5173','http://[::1]:3000','http://192.168.31.200:3000'];
    for(const [i,origin] of origins.entries()){
      for(const route of ['/v3/quote','/quote/config','/solana/token','/solana/security']){
        const response=await request({ip:`127.0.1.${i+1}`,route,method:route==='/v3/quote'?'POST':'GET',headers:{origin,referer:`${origin}/swap`}});
        assert.equal(response.status,200);assert.equal(response.headers['access-control-allow-origin'],origin);
        assert.equal(response.headers['cache-control'],'no-store');
        const preflight=await request({route,method:'OPTIONS',headers:{origin}});
        assert.equal(preflight.status,204);assert.equal(preflight.headers['access-control-allow-origin'],origin);
      }
    }
    for(const origin of ['https://evil.invalid','https://muskswap.ai.evil.invalid','https://evil-muskswap.club','null','http://192.168.31.201:3000']){
      assert.equal((await request({headers:{origin,referer:'https://muskswap.ai/swap'}})).status,403);
      assert.equal((await request({method:'OPTIONS',headers:{origin}})).status,403);
    }
    assert.equal((await request({headers:{origin:''}})).status,403);
    assert.equal((await request({headers:{referer:'https://evil.invalid/'}})).status,403);
    assert.equal((await request({headers:{origin:'',referer:'https://muskswap.ai/swap'}})).status,200);
    assert.equal((await request({headers:{origin:'',referer:'https://www.muskswap.ai/swap'}})).status,200);
    for(const [i,origin] of ['https://muskx.club','https://muskswap.org'].entries()){
      for(const route of ['/v3/quote','/quote/config']){
        const method=route==='/quote/config'?'GET':'POST',ip=`127.0.7.${i+1}`;
        const r=await request({ip,route,method,headers:{origin}});
        assert.equal(r.status,200);assert.equal(r.headers['access-control-allow-origin'],origin);
        assert.equal((await request({ip,route,method,headers:{origin:'',referer:`${origin}/swap`}})).status,200);
        for(const source of [`${origin}.evil.invalid`,origin.replace('https://','https://www.'),origin.replace('https://','http://'),`${origin}:8443`]){
          assert.equal((await request({ip,route,method,headers:{origin:source,referer:`${origin}/swap`}})).status,403);
          assert.equal((await request({ip,route,method:'OPTIONS',headers:{origin:source}})).status,403);
          assert.equal((await request({ip,route,method,headers:{origin,referer:`${source}/swap`}})).status,403);
        }
      }
    }
    for(const source of ['https://www.muskswap.ai.evil.invalid','https://fafafa.muskswap.ai','http://www.muskswap.ai','https://www.muskswap.ai:8443']){
      assert.equal((await request({headers:{origin:source,referer:'https://www.muskswap.ai/swap'}})).status,403);
      assert.equal((await request({method:'OPTIONS',headers:{origin:source}})).status,403);
      assert.equal((await request({headers:{origin:'https://www.muskswap.ai',referer:`${source}/swap`}})).status,403);
    }
    assert.equal((await request({method:'GET'})).status,405);
    assert.equal((await request({route:'/pools/quote2'})).status,404);
  });
  await check('预检不占报价额度',async()=>{
    const ip='127.0.2.1';
    const before=await Promise.all(Array.from({length:50},()=>request({ip,method:'OPTIONS'})));
    assert.ok(before.every(r=>r.status===204));
    const after=await Promise.all(Array.from({length:10},()=>request({ip})));
    assert.ok(after.every(r=>r.status===200));
  });
  await check('配置与 Solana GET、报价 POST 共用额度，方法与来源隔离',async()=>{
    assert.equal((await request({route:'/quote/config'})).status,405);
    assert.equal((await request({route:'/quote/config',method:'GET',headers:{origin:'https://evil.invalid'}})).status,403);
    for(const route of ['/solana/token','/solana/security']){
      assert.equal((await request({route})).status,405);
      assert.equal((await request({route,method:'GET',headers:{origin:'https://evil.invalid'}})).status,403);
      const r=await request({ip:'127.0.2.8',route:route+'?address=invalid',method:'GET',headers:{authorization:'private',cookie:'private=1'}});
      assert.equal(r.status,200);
      assert.equal(JSON.parse(r.body).path,route+'?address=invalid');
      assert.equal(JSON.parse(r.body).authorization,undefined);assert.equal(JSON.parse(r.body).cookie,undefined);
    }
    const routes=['/v3/quote','/quote/config','/solana/token','/solana/security'];
    const rows=await Promise.all(Array.from({length:60},(_,i)=>request({ip:'127.0.2.2',target:i%2?port:alternate,
      route:routes[i%routes.length],method:i%routes.length===0?'POST':'GET'})));
    const accepted=rows.filter(r=>r.status===200).length;
    assert.ok(rows.every(r=>[200,429].includes(r.status)));assert.ok(accepted>=10&&accepted<=20);
    return {accepted,rejected:rows.length-accepted};
  });
  await check('同 IP 超限、跨端口共享、429 可读及伪造转发头不能绕过',async()=>{
    const rows=await Promise.all(Array.from({length:60},(_,i)=>request({ip:'127.0.3.1',target:i%2?port:alternate,route:'/v3/quote',
      headers:{origin:i%2?'https://muskswap.club':'https://muskswap.ai','x-forwarded-for':`192.0.2.${i+1}`,'x-real-ip':`198.51.100.${i+1}`}})));
    assert.ok(rows.every(r=>[200,429].includes(r.status)));
    const rejected=rows.filter(r=>r.status===429),accepted=rows.length-rejected.length;
    assert.ok(accepted>=10&&accepted<=20,`unexpected accepted count: ${accepted}`);
    for(const r of rejected){
      assert.equal(r.headers['retry-after'],'1');
      assert.ok(r.headers['access-control-allow-origin']);
      assert.equal(r.headers['access-control-expose-headers'],'Retry-After');
      assert.equal(JSON.parse(r.body).error,'CANDIDATE_RATE_LIMITED');
    }
    assert.equal((await request({ip:'127.0.3.2'})).status,200);
    await pause(1200);assert.equal((await request({ip:'127.0.3.1'})).status,200);
    return {accepted,rejected:rejected.length};
  });
  await check('持续速率与短时突发分别验证',async()=>{
    const statuses=[];
    for(let i=0;i<35;i++){statuses.push((await request({ip:'127.0.4.1'})).status);await pause(40);}
    assert.ok(statuses.includes(429));assert.ok(statuses.includes(200));
    for(let i=0;i<12;i++){assert.equal((await request({ip:'127.0.4.2'})).status,200);await pause(120);}
    return {overRateRejected:statuses.filter(s=>s===429).length};
  });
  await check('可信 CDN 同出口区分客户端、只取最后地址且其他入口不改 IP',async()=>{
    const ip='127.0.6.1',client='198.51.100.100';
    const rows=await Promise.all(Array.from({length:40},(_,i)=>request({ip,target:i%2?alternate:port,
      headers:{'x-forwarded-for':`203.0.113.${i+1}, ${client}`,'x-real-ip':`192.0.2.${i+1}`}})));
    const accepted=rows.filter(r=>r.status===200).length,rejected=rows.filter(r=>r.status===429).length;
    assert.equal(accepted+rejected,40);assert.ok(accepted>=10&&accepted<=20);assert.ok(rejected>0);
    assert.equal((await request({ip,headers:{'x-forwarded-for':'203.0.113.1, 198.51.100.101'}})).status,200);
    assert.equal((await request({ip,route:'/v3/health',method:'GET',headers:{'x-forwarded-for':client}})).status,404);
    const log=await readFile(path.join(run,'logs/candidate-access.log'),'utf8');
    assert.match(log,/198\.51\.100\.100 POST \/v3\/quote (?:200|429) [\d.]+ peer=127\.0\.6\.1/);
    assert.match(log,/198\.51\.100\.101 POST \/v3\/quote 200 [\d.]+ peer=127\.0\.6\.1/);
    assert.match(log,/127\.0\.6\.1 GET \/v3\/health 404 [\d.]+ peer=127\.0\.6\.1/);
    return {accepted,rejected,otherClientIndependent:true,scopeIsolated:true};
  });
  await check('超过 32 条有效流保持连接、增量先返回',async()=>{
    const opened=[],ended=[];
    try{
      for(let i=0;i<40;i++){
        opened.push(new Promise((resolve,reject)=>{
          const req=http.request({hostname:'127.0.0.1',localAddress:`127.0.5.${1+Math.floor(i/10)}`,port,path:'/v3/quote',method:'POST',agent:false,
            headers:{host:'api.muskswap.ai',origin:'https://muskswap.ai','user-agent':'MuskSwapAcceptance','x-test-hold':'1'},
            signal:AbortSignal.timeout(10000)},res=>{
            if(res.statusCode!==200){res.resume();reject(Error(`stream status ${res.statusCode}`));return;}
            res.once('data',()=>resolve());
            ended.push(new Promise((r,j)=>{res.on('end',r);res.on('error',j);}));
          });req.on('error',reject);req.end();
        }));
      }
      await Promise.all(opened);assert.equal(held.size,40);
    }finally{for(const res of held)res.end('{"type":"end"}\n');await Promise.allSettled(ended);}
    return {concurrentStreams:40};
  });
  await check('已移除的健康入口不消耗额度，其他站点保持原行为',async()=>{
    const rows=await Promise.all(Array.from({length:50},()=>request({route:'/v3/health',method:'GET',headers:{origin:'https://evil.invalid'}})));
    assert.ok(rows.every(r=>r.status===404));
    const others=await Promise.all(Array.from({length:30},()=>request({target:other,headers:{origin:'https://evil.invalid',authorization:'test-fixture',cookie:'fixture=1'}})));
    for(const r of others){assert.equal(r.status,200);assert.equal(JSON.parse(r.body).authorization,'test-fixture');}
    assert.equal((await request({route:'/health',method:'GET',headers:{origin:''}})).status,404);
  });
}finally{
  for(const res of held)res.end();
  if(child?.exitCode===null){
    command(['-s','quit']);
    for(let i=0;i<50&&child.exitCode===null;i++)await pause(100);
    if(child.exitCode===null)throw Error('Isolated Nginx did not stop');
  }
  await new Promise(resolve=>upstream.close(resolve));
  await writeFile(path.join(run,'report.json'),JSON.stringify({isolated:true,productionChanged:false,results},null,2));
  console.log(`Report: ${path.join(run,'report.json')}`);
}

/** Test request-body limits without authenticating or creating application files. */
async function verifyUploadLimits(local){
  const results=[],probe='/__nginx_upload_verify_'+Date.now(),limit=100*1024*1024;
  async function send(host,route,bytes){
    const start=Date.now();let sent=false,tls=false;
    const status=await new Promise((resolve,reject)=>{
      const req=https.request({hostname:local?'127.0.0.1':host,servername:host,port:443,path:route,method:'POST',agent:false,
        signal:AbortSignal.timeout(180000),headers:{host,origin:'https://muskswap.ai','user-agent':'MuskSwapUploadAcceptance',
          'content-type':'application/octet-stream','content-length':bytes,expect:'100-continue'}},res=>{
          tls=res.socket.authorized;res.resume();res.on('error',reject);res.on('end',()=>resolve(res.statusCode));
        });
      req.on('error',reject);req.on('continue',()=>{sent=true;req.end(Buffer.alloc(bytes,0x61));});req.flushHeaders();
    });
    assert.equal(tls,true);
    return {host,path:route,requestBytes:bytes,status,bodySent:sent,tlsVerified:tls,ms:Date.now()-start};
  }
  // Nonexistent application route: prove proxy acceptance without creating business files.
  const accepted=await send('fafafa.muskswap.ai',probe,limit);
  assert.ok([200,400,401,403,404,405,415].includes(accepted.status));assert.equal(accepted.bodySent,true);results.push(accepted);
  const rejected=await send('fafafa.muskswap.ai',probe,limit+1);
  assert.equal(rejected.status,413);assert.equal(rejected.bodySent,false);results.push(rejected);
  const quote=await send('api.muskswap.ai','/v3/quote',256*1024+1);
  assert.equal(quote.status,413);results.push(quote);
  const report={mode:local?'server-loopback-tls':'public-https',at:new Date().toISOString(),
    scope:'Nginx upload boundary; does not test authenticated application upload',results};
  if(!local){
    const dir=path.join(root,'.tmp/backend-candidates-validation');await mkdir(dir,{recursive:true});
    await writeFile(path.join(dir,'nginx-upload-limits-public.json'),JSON.stringify(report,null,2));
  }
  console.log(JSON.stringify(report));
}

/** Invalid POST bodies exercise Nginx and input validation without source/RPC work. */
async function verifyDeployedEdge(local){
  const agent=new https.Agent({keepAlive:true,maxSockets:16}),results=[],addresses=new Set();
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const request=({port=443,method='POST',route='/v3/quote',headers={},ip='127.0.0.2',host='api.muskswap.ai'}={})=>
    new Promise((resolve,reject)=>{
      const req=https.request({hostname:local?'127.0.0.1':host,servername:host,port,path:route,method,
        agent,...(local?{localAddress:ip}:{}),signal:AbortSignal.timeout(10000),
        headers:{host,origin:'https://muskswap.ai','user-agent':'MuskSwapDeploymentCheck','content-type':'application/json',...headers}},res=>{
          assert.equal(res.socket.authorized,true);addresses.add(res.socket.remoteAddress);
          const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);
          res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));
        });req.on('error',reject);req.end(method==='POST'?'{}':undefined);
    });
  const check=async(name,run)=>{const details=await run();results.push({name,passed:true,...details});};
  try{
    await check('生产域名、本地开发、Referer 和来源拒绝',async()=>{
      for(const route of ['/v3/quote','/solana/token','/solana/security']) {
      const method=route==='/v3/quote'?'POST':'GET';
      for(const origin of ['https://muskswap.ai','https://www.muskswap.ai','https://muskswap.club','https://app.muskswap.club','https://www.muskswap.club',
        'https://muskx.club','https://muskswap.org',
        'http://localhost:3000','https://127.0.0.1:5173','http://[::1]:3000','http://192.168.31.200:3000']){
        const r=await request({route,method,headers:{origin,referer:`${origin}/swap`}});assert.equal(r.status,400);assert.equal(r.headers['access-control-allow-origin'],origin);
        assert.equal(JSON.parse(r.body).error,route==='/v3/quote'?'INVALID_REQUEST_OR_CHAIN':'INVALID_SOLANA_MINT');
        const preflight=await request({route,method:'OPTIONS',headers:{origin}});
        assert.equal(preflight.status,204);assert.equal(preflight.headers['access-control-allow-origin'],origin);
        await pause(120);
      }
      for(const origin of ['https://evil.invalid','https://muskswap.ai.evil.invalid','https://evil-muskswap.club','null','http://192.168.31.201:3000']){
        assert.equal((await request({route,method,headers:{origin,referer:'https://muskswap.ai/swap'}})).status,403);
        assert.equal((await request({route,method:'OPTIONS',headers:{origin}})).status,403);
      }
      assert.equal((await request({route,method,headers:{origin:''}})).status,403);
      assert.equal((await request({route,method,headers:{referer:'https://evil.invalid/'}})).status,403);
      assert.equal((await request({route,method,headers:{origin:'',referer:'https://muskswap.ai/swap'}})).status,400);
      await pause(1200);
      }
    });
    await check('新增域名精确匹配、配置读取及 Referer 回退',async()=>{
      const origins=['https://muskx.club','https://muskswap.org'];
      for(const origin of origins){
        for(const route of ['/v3/quote','/quote/config']){
          const method=route==='/quote/config'?'GET':'POST',status=route==='/quote/config'?200:400;
          const r=await request({route,method,headers:{origin}});
          assert.equal(r.status,status);assert.equal(r.headers['access-control-allow-origin'],origin);
          if(route==='/quote/config')assert.ok(JSON.parse(r.body).chains['56']);
          const preflight=await request({route,method:'OPTIONS',headers:{origin}});
          assert.equal(preflight.status,204);assert.equal(preflight.headers['access-control-allow-origin'],origin);
          assert.equal((await request({route,method,headers:{origin:'',referer:`${origin}/swap`}})).status,status);
          for(const source of [`${origin}.evil.invalid`,origin.replace('https://','https://www.'),origin.replace('https://','http://'),`${origin}:8443`]){
            assert.equal((await request({route,method,headers:{origin:source,referer:`${origin}/swap`}})).status,403);
            assert.equal((await request({route,method:'OPTIONS',headers:{origin:source}})).status,403);
            assert.equal((await request({route,method,headers:{origin,referer:`${source}/swap`}})).status,403);
          }
          await pause(250);
        }
      }
      return {origins,quoteStatus:400,configStatus:200,preflightStatus:204,refererFallback:true,rejectedVariantsPerOrigin:4};
    });
    await check('www 来源精确匹配及 Referer 回退',async()=>{
      const origin='https://www.muskswap.ai';
      const r=await request({headers:{origin}});
      assert.equal(r.status,400);assert.equal(r.headers['access-control-allow-origin'],origin);
      assert.equal((await request({headers:{origin:'',referer:`${origin}/swap`}})).status,400);
      for(const source of ['https://www.muskswap.ai.evil.invalid','https://fafafa.muskswap.ai','http://www.muskswap.ai','https://www.muskswap.ai:8443']){
        assert.equal((await request({headers:{origin:source,referer:`${origin}/swap`}})).status,403);
        assert.equal((await request({method:'OPTIONS',headers:{origin:source}})).status,403);
        assert.equal((await request({headers:{origin,referer:`${source}/swap`}})).status,403);
      }
      return {origin,originOnlyStatus:400,refererOnlyStatus:400,rejectedVariants:4};
    });
    await pause(1200);
    await check('预检、真实 IP 限流、伪造转发头、可读 429 和恢复',async()=>{
      const options=await Promise.all(Array.from({length:30},()=>request({method:'OPTIONS'})));
      assert.ok(options.every(r=>r.status===204));
      const routes=['/v3/quote','/quote/config','/solana/token','/solana/security'];
      const rows=await Promise.all(Array.from({length:40},(_,i)=>request({port:local&&i%2?9999:443,
        route:routes[i%routes.length],method:i%routes.length===0?'POST':'GET',
        headers:{origin:i%2?'https://muskswap.club':'https://muskswap.ai','x-forwarded-for':`192.0.2.${i+1}`,'x-real-ip':`198.51.100.${i+1}`}})));
      assert.ok(rows.every(r=>[200,400,429].includes(r.status)));
      const allowed=rows.filter(r=>r.status!==429),limited=rows.filter(r=>r.status===429);
      assert.ok(allowed.length>0&&limited.length>0);
      for(const r of limited){
        assert.equal(r.headers['retry-after'],'1');assert.ok(r.headers['access-control-allow-origin']);
        assert.equal(r.headers['access-control-expose-headers'],'Retry-After');
        assert.equal(JSON.parse(r.body).error,'CANDIDATE_RATE_LIMITED');
      }
      if(local)assert.equal((await request({ip:'127.0.0.3'})).status,400);
      for(const route of ['/health','/v3/health']){
        const r=await request({route,method:'GET',headers:{origin:''}});assert.equal(r.status,404);
      }
      await pause(1200);assert.equal((await request()).status,400);
      return {accepted:allowed.length,rejected:limited.length,shared443And9999:local,differentIpTested:local};
    });
    await check('旧路由隔离与其他站点可用',async()=>{
      for(const route of ['/v2/candidates','/v2/quote','/v2/health','/internal/benchmark/candidates'])
        assert.equal((await request({route})).status,404);
      assert.equal((await request({route:'/pools/quote2',method:'GET',headers:{origin:''}})).status,404);
      assert.equal((await request({route:'/market/dexscreener/token-pairs/v1/bsc/test',method:'GET',headers:{origin:''}})).status,404);
      const other=await request({host:'fafafa.muskswap.ai',route:'/',method:'GET',headers:{origin:'https://evil.invalid'}});
      assert.ok(other.status<500&&other.status!==429);
      return {otherStatus:other.status};
    });
    const report={mode:local?'server-loopback-tls':'public-https',at:new Date().toISOString(),
      addresses:[...addresses],noValidQuoteRequests:true,results};
    if(!local){
      const base=path.join(root,'.tmp/backend-candidates-validation');await mkdir(base,{recursive:true});
      await writeFile(path.join(base,'production-edge-public.json'),JSON.stringify(report,null,2));
    }
    console.log(JSON.stringify(report));
  }finally{agent.destroy();}
}
