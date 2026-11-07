import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { registerSolanaProxy } from '../solana-proxy';

const mint = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const other = 'So11111111111111111111111111111111111111112';
const url = (kind = 'token', address = mint) => `/solana/${kind}?address=${address}`;
const fixture = (options: Parameters<typeof registerSolanaProxy>[1]) => {
  const app = Fastify({ logger: false });registerSolanaProxy(app, { report: () => {}, ...options });return app;
};

test('Solana proxies validate a single case-sensitive 32-byte mint and reject destination injection', async () => {
  let calls = 0;
  const app = fixture({ fetcher: async () => { calls++;return Response.json({}); } });
  try {
    for (const path of ['/solana/token',url('token','invalid'),url('token','111111111111111111111111111111111'),
      `${url()}&address=${other}`,`${url()}&url=https://evil.invalid`,url('security','..%2F..%2Fmetadata')]) {
      const r = await app.inject({ method: 'GET', url: path });assert.equal(r.statusCode,400);
    }
    assert.equal(calls,0);
    assert.equal((await app.inject({ method:'GET',url:'/solana/unknown' })).statusCode,404);
  } finally { await app.close(); }
});

test('successful raw JSON preserves large integers; both routes use fixed hosts without credentials or redirects', async () => {
  const calls: {url:string;init?:RequestInit}[] = [], raw = '{"supply":18446744073709551615,"symbol":"JUP"}';
  const app = fixture({ fetcher: async (input,init) => { calls.push({url:String(input),init});return new Response(raw); } });
  try {
    for (const kind of ['token','security']) {
      const r = await app.inject({ method:'GET',url:url(kind),headers:{cookie:'private=1',authorization:'secret'} });
      assert.equal(r.statusCode,200);assert.equal(r.body,raw);assert.equal(r.headers['cache-control'],'no-store');
    }
    assert.equal(calls[0].url,`https://sol-explorer.pancakeswap.com/api/cached/v1/tokens/metadata/${mint}`);
    assert.equal(calls[1].url,`https://api.rugcheck.xyz/v1/tokens/${mint}/report`);
    for (const call of calls) {
      assert.equal(call.init?.redirect,'error');assert.equal(call.init?.method,'GET');
      const headers = new Headers(call.init?.headers);assert.equal(headers.get('authorization'),null);assert.equal(headers.get('cookie'),null);
    }
  } finally { await app.close(); }
});

test('same-mint concurrent users share one call; five-second cache does not renew on hits or mix sources/mints', async () => {
  let time = 1000,calls = 0;
  let release!: () => void;const held = new Promise<void>(resolve => { release=resolve; });
  const app = fixture({ now:()=>time,fetcher:async()=>{calls++;await held;return Response.json({call:calls});} });
  try {
    const pending = Array.from({length:12},()=>app.inject({method:'GET',url:url()}));
    await new Promise(r=>setTimeout(r,20));assert.equal(calls,1);release();
    const responses = await Promise.all(pending);assert.ok(responses.every(r=>r.statusCode===200));
    time=5999;await app.inject({method:'GET',url:url()});assert.equal(calls,1);
    time=6000;await app.inject({method:'GET',url:url()});assert.equal(calls,2);
    await app.inject({method:'GET',url:url('security')});await app.inject({method:'GET',url:url('token',other)});assert.equal(calls,4);
  } finally { release();await app.close(); }
});

test('upstream errors preserve status and Retry-After without message leakage or caching', async () => {
  for (const status of [400,404,429,500,503]) {
    let calls=0;
    const app=fixture({fetcher:async()=>{calls++;return Response.json({message:'private upstream detail'},{status,headers:{'retry-after':'7'}});}});
    try {
      for(let i=0;i<2;i++){
        const r=await app.inject({method:'GET',url:url('security')});assert.equal(r.statusCode,status);
        assert.equal(r.headers['retry-after'],'7');assert.deepEqual(r.json(),{error:'SOLANA_UPSTREAM_ERROR'});
      }
      assert.equal(calls,2);
    } finally { await app.close(); }
  }
});

test('invalid JSON, oversized responses and redirects fail without being cached', async () => {
  for (const response of [()=>new Response('<html>bad</html>'),()=>new Response('{"large":"12345678901234567890"}'),
    ()=>new Response(null,{status:302,headers:{location:'http://127.0.0.1/'}})]) {
    let calls=0;const app=fixture({maxBytes:20,fetcher:async()=>{calls++;return response();}});
    try {
      for(let i=0;i<2;i++)assert.equal((await app.inject({method:'GET',url:url()})).statusCode,502);
      assert.equal(calls,2);
    } finally { await app.close(); }
  }
});

test('five-second transport deadline cancels an unfinished body and permits later recovery', async () => {
  let calls=0,aborted=false;
  const app=fixture({timeoutMs:25,fetcher:async(_url,init)=>{
    if(++calls>1)return Response.json({risks:[]});
    return new Response(new ReadableStream({start(controller){init!.signal!.addEventListener('abort',()=>{aborted=true;controller.error(init!.signal!.reason);},{once:true});}}));
  }});
  try {
    assert.equal((await app.inject({method:'GET',url:url('security')})).statusCode,504);assert.equal(aborted,true);
    assert.equal((await app.inject({method:'GET',url:url('security')})).statusCode,200);assert.equal(calls,2);
  } finally { await app.close(); }
});
