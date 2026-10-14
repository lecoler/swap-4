import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { encodeAbiParameters, encodeFunctionData, encodeErrorResult, parseAbiParameters, decodeErrorResult, keccak256 } from 'viem';
import { prepareSearchRequest } from '../scripts/request-tools.mjs';
import { compile } from '../scripts/compile.mjs';
import { localVM, USER, OTHER, ZERO, MAX } from './vm.mjs';

// Shared adapters use the chain-qualified import spelling; this test's source
// root is already robinhood, so normalize it without changing production builds.
const build = compile({ tests: true, transformInput: (input) => ({ ...input,
  settings: { ...input.settings, remappings: ['robinhood/='] } }) });
const encode = (types, values) => encodeAbiParameters(parseAbiParameters(types), values);
async function setup() {
  const { artifacts } = await build;
  const e = await localVM(artifacts);
  const weth = await e.deploy('MockWrapped');
  const usd = await e.deploy('MockToken', [0]);
  const a = await e.deploy('MockToken', [0]);
  const b = await e.deploy('MockToken', [0]);
  const main = await e.deploy('SwapExecutor', [USER, weth.address, usd.address]);
  const factory = await e.deploy('MockFactory');
  const adapter = await e.deploy('UniswapV2Adapter', [main.address, factory.address]);
  const candidate = await e.deploy('LegacyCandidatePools');
  async function pool(x, y) {
    const address = await e.call(factory, 'createPair', [x.address, y.address]);
    const p = e.at('MockPair', address);
    await e.call(x, 'mint', [address, 10n ** 24n]); await e.call(y, 'mint', [address, 10n ** 24n]);
    await e.call(p, 'sync'); return p;
  }
  async function fund(token, amount = 10n ** 22n) {
    await e.call(token, 'mint', [USER, amount]); await e.call(token, 'approve', [main.address, MAX]);
  }
  return { ...e, weth, usd, a, b, main, factory, adapter, candidate, pool, fund,
    call: (c, fn, args, opts) => e.call(c, fn, c.name === 'PathQuoter' && fn.startsWith('quoteBest') ? [prepareSearchRequest(args[0]), ...args.slice(1)] : args, opts) };
}
const segment = (adapter, tokens, pools, recipient = OTHER, context = '0x') => ({ adapter,
  params: { tokens, hopData: pools.map((p) => encode('address', [p.address])), recipient, context } });
const step = (s, amount, out = 0n) => ({ segment: s, fundingAmount: amount, amountInMax: amount, amountOut: out });
const request = (input, output, amount, limit, steps, feeNode = MAX, recipient = OTHER) => ({ tokenIn: input, tokenOut: output, recipient, amount, limit, plan: { segments: steps, feeNode } });
async function rejectsError(fn, contract, errorName) {
  await assert.rejects(fn, (e) => { assert.equal(decodeErrorResult({ abi: contract.abi, data: e.data }).errorName, errorName); return true; });
}
const quoteContext = { recipient: OTHER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };

async function taxSetup() {
  const e = await setup(), pair = await e.pool(e.weth, e.a);
  const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);
  const helper = await e.deploy('TaxSimulator', [USER, e.main.address, fixed.address]);
  const nativeAmount = 10n ** 15n;
  await e.raw({ to: helper.address, value: nativeAmount });
  const conversion = { adapter: ZERO, params: { tokens: [ZERO, e.weth.address], hopData: ['0x'], recipient: e.main.address, context: '0x' } };
  const plan = { segments: [step(conversion, 0n), step(segment(e.adapter.address, [e.weth.address, e.a.address], [pair]), 0n)], feeNode: 0n };
  const funding = { nativeAmount, plan };
  const path = { tokenIn: ZERO, tokenOut: e.a.address, funding: { nativeAmount, plan: { segments: [], feeNode: MAX } }, plan,
    exactOutput: false, amountOut: 0n, gasLimit: 6_000_000n };
  const transfer = { token: e.a.address, recipient: OTHER, funding, gasLimit: 6_000_000n };
  const probe = async (method, request) => {
    try { await e.call(helper, method, [request]);assert.fail('probe must revert'); }
    catch (error) { return decodeErrorResult({ abi: helper.abi, data: error.data }); }
  };
  return { ...e, pair, fixed, helper, nativeAmount, plan, path, transfer, probe };
}

test('tax helper measures EI residual without charging quote-included fees and rolls back all state', async () => {
  const e = await taxSetup();
  const before = await e.call(e.pair, 'getReserves');
  for (const tax of [0, 500]) {
    await e.call(e.a, 'setTax', [tax]);
    const result = await e.probe('simulatePathTax', e.path);
    assert.equal(result.errorName, 'PathTaxResult');
    const measured = result.args[1];
    assert.equal(measured.deductionBps, BigInt(tax));
    assert.ok(measured.actual.feeReceived > 0n);
    assert.equal(measured.expectedInput, e.nativeAmount);
    assert.deepEqual(await e.call(e.pair, 'getReserves'), before);
    assert.equal(await e.call(e.a, 'balanceOf', [e.helper.address]), 0n);
    assert.equal(await e.call(e.a, 'allowance', [e.helper.address, e.main.address]), 0n);
  }
});

test('tax helper uses actual EO, verifies target, reports refunds and cannot exceed sample budget', async () => {
  const e = await taxSetup();
  const result = await e.probe('simulatePathTax', { ...e.path, exactOutput: true, amountOut: 10n ** 13n });
  assert.equal(result.errorName, 'PathTaxResult');
  const measured = result.args[1];
  assert.equal(measured.deductionBps, 0n);
  assert.ok(measured.actual.amountOutReceived >= 10n ** 13n);
  assert.ok(measured.actual.inputRefundReceived > 0n);
  assert.equal(measured.actual.inputDebited - measured.actual.inputRefundReceived, measured.actual.amountInSpent);
  const rejected = await e.probe('simulatePathTax', { ...e.path, exactOutput: true, amountOut: 10n ** 20n });
  assert.equal(rejected.errorName, 'SimulationUnavailable');
  assert.equal(await e.call(e.a, 'balanceOf', [e.helper.address]), 0n);
});

test('tax helper transfer samples exclude acquisition tax and keep pre-existing balances untouched', async () => {
  const e = await taxSetup();
  await e.call(e.a, 'mint', [e.helper.address, 98765n]);
  await e.call(e.a, 'mint', [OTHER, 4567n]);
  await e.call(e.a, 'setTax', [731]);
  const result = await e.probe('simulateTransferTax', e.transfer);
  assert.equal(result.errorName, 'TransferTaxResult');
  const measured = result.args[1];
  assert.equal(measured.sent, measured.acquired / 10n);
  assert.equal(measured.taxBps, 731n);
  assert.equal(measured.received, measured.sent - measured.sent * 731n / 10000n);
  assert.equal(await e.call(e.a, 'balanceOf', [e.helper.address]), 98765n);
  assert.equal(await e.call(e.a, 'balanceOf', [OTHER]), 4567n);
  await e.call(e.a, 'setRestrictedSender', [e.helper.address]);
  assert.equal((await e.probe('simulateTransferTax', e.transfer)).errorName, 'SimulationUnavailable');
});

test('tax helper binds dependencies, denies direct workers/rescue and rejects unrelated funding endpoints', async () => {
  const e = await taxSetup();
  await rejectsError(() => e.call(e.helper, 'runTransfer', [e.transfer]), e.helper, 'Unauthorized');
  await rejectsError(() => e.call(e.helper, 'runPath', [e.path]), e.helper, 'Unauthorized');
  await rejectsError(() => e.call(e.helper, 'rescue', [ZERO, OTHER, 1n], { from: OTHER }), e.helper, 'Unauthorized');
  assert.equal((await e.probe('simulateTransferTax', { ...e.transfer, token: e.b.address })).errorName, 'SimulationUnavailable');
  assert.equal((await e.probe('simulateTransferTax', { ...e.transfer, recipient: e.helper.address })).errorName, 'SimulationUnavailable');
  assert.equal((await e.probe('simulateTransferTax', { ...e.transfer, gasLimit: 21_000_000n })).errorName, 'InvalidProbe');
  await assert.rejects(() => e.deploy('TaxSimulator', [USER, e.adapter.address, e.fixed.address]));
  await e.call(e.helper, 'rescue', [ZERO, OTHER, e.nativeAmount]);
  assert.equal((await e.probe('simulateTransferTax', e.transfer)).errorName, 'SimulationUnavailable');
});

test('tax helper isolates forged success errors and gas exhaustion as unavailable', async () => {
  const e = await taxSetup();
  const bad = await e.deploy('MockTaxQuoterFailure', [e.main.address]);
  const helper = await e.deploy('TaxSimulator', [USER, e.main.address, bad.address]);
  await e.raw({ to: helper.address, value: e.nativeAmount });
  const forged = encodeErrorResult({ abi: helper.abi, errorName: 'TransferTaxResult',
    args: ['0x' + '11'.repeat(32), { acquired: 100n, sent: 10n, received: 10n, taxBps: 0n }] });
  for (const burn of [false, true]) {
    await e.call(bad, 'setFailure', [forged, burn]);
    await rejectsError(() => e.call(helper, 'simulateTransferTax', [{ ...e.transfer, gasLimit: 500000n }]), helper, 'SimulationUnavailable');
    assert.equal(await e.call(e.a, 'balanceOf', [OTHER]), 0n);
  }
});

test('direct depth batches preserve order and isolate absent, zero, malformed and gas-burning pools',async()=>{
  const e=await setup(),pair=await e.pool(e.a,e.b),bad=await e.deploy('MockDepthFailure');
  const v3=await e.deploy('MockV3Pool',[e.a.address,e.b.address]);
  for(const mode of [0n,1n,2n,3n]){
    await e.call(bad,'setMode',[mode]);
    const v2r=await e.call(e.candidate,'readV2Depths',[[pair.address,bad.address,ZERO,pair.address]]);
    assert.deepEqual(v2r,[[10n**24n,0n,0n,10n**24n],[1,3,0,1]]);
    const v3r=await e.call(e.candidate,'readV3Depths',[[v3.address,bad.address,ZERO,v3.address]]);
    assert.deepEqual(v3r,[[1n,0n,0n,1n],[1,3,0,1]]);
  }
  await e.call(v3,'setLiquidity',[0n]);
  assert.deepEqual(await e.call(e.candidate,'readV3Depths',[[v3.address]]),[[0n],[2]]);
  const emptyPair=await e.call(e.factory,'createPair',[e.a.address,e.usd.address]);
  assert.deepEqual(await e.call(e.candidate,'readV2Depths',[[emptyPair]]),[[0n],[2]]);
  assert.deepEqual(await e.call(e.candidate,'readV2Depths',[[]]),[[],[]]);
  assert.deepEqual(await e.call(e.candidate,'readV3Depths',[[]]),[[],[]]);
  const manager=await e.deploy('MockV4DiscoveryManager');
  const key={currency0:ZERO,currency1:OTHER,fee:3000,tickSpacing:60,hooks:ZERO};
  const empty={...key,fee:500},missing={...key,fee:100};
  const id=k=>keccak256(encode('address,address,uint24,int24,address',[k.currency0,k.currency1,k.fee,k.tickSpacing,k.hooks]));
  await e.call(manager,'set',[key,1n,(1n<<128n)-1n]);await e.call(manager,'set',[empty,1n,0n]);
  const ids=[id(key),id(missing),id(empty),id(key)];
  assert.deepEqual(await e.call(e.candidate,'readV4Depths',[manager.address,ids]),[[(1n<<128n)-1n,0n,0n,(1n<<128n)-1n],[1,0,2,1]]);
  for(const mode of [1n,2n,3n]){
    await e.call(manager,'setBatchMode',[mode]);
    assert.deepEqual((await e.call(e.candidate,'readV4Depths',[manager.address,ids]))[1],[3,3,3,3]);
  }
  assert.deepEqual(await e.call(e.candidate,'readV4Depths',[ZERO,[]]),[[],[]]);
  assert.deepEqual((await e.call(e.candidate,'readV4Depths',[ZERO,ids]))[1],[3,3,3,3]);
});

test('layered discovery matches an independent exhaustive simple-path oracle for odd/even hops and native conversion', async () => {
  const { artifacts }=await build; const e=await localVM(artifacts);
  const candidate=await e.deploy('LegacyCandidatePools');
  const coins=[ZERO,...Array.from({length:6},(_,i)=>'0x'+(100+i).toString(16).padStart(40,'0'))];
  const template={fee:3000,tickSpacing:60,hooks:ZERO};
  const oracle=(edges,start,goal,hops,wrap)=>{
    const included=new Set();let found=false;
    function walk(here,remaining,seen,path){
      if(here===goal){found=true;for(const edge of path)if(edge!==null)included.add(edge);return;}
      for(let next=0;next<coins.length;next++)if(!seen.has(next)){
        const id=[here,next].sort((a,b)=>a-b).join(':');const used=new Set([...seen,next]);
        if(remaining>0&&edges.has(id))walk(next,remaining-1,used,[...path,id]);
        if(wrap&&((here===0&&next===1)||(here===1&&next===0)))walk(next,remaining,used,[...path,null]);
      }
    }
    walk(start,hops,new Set([start]),[]);return {included:[...included].sort(),found};
  };
  let seed=1729;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  for(let sample=0;sample<8;sample++){
    const state=await e.deploy('MockV4State');const edges=new Set();
    for(let a=0;a<coins.length;a++)for(let b=a+1;b<coins.length;b++)if(random()<0.35){
      const key={currency0:coins[a],currency1:coins[b],...template};
      await e.call(state,'set',[key,1n]);await e.call(state,'setLiquidity',[key,100n]);edges.add(`${a}:${b}`);
    }
    for(const hops of [1,2,3,4,5])for(const wrap of [false,true]){
      const req={tokenIn:coins[0],tokenOut:coins[6],intermediates:coins.slice(1,6),maxHops:BigInt(hops),wrappedNative:wrap?coins[1]:ZERO,
        v2Sources:[],v3Sources:[],v4Sources:[{manager:state.address,stateView:state.address,templates:[template]}]};
      const result=await e.call(candidate,'findCandidates',[req]);const expected=oracle(edges,0,6,hops,wrap);
      assert.equal(result.hasRoute,expected.found,`sample=${sample}, hops=${hops}, wrap=${wrap}`);
      const actual=result.pools.map(p=>[coins.indexOf(p.key.currency0.toLowerCase()),coins.indexOf(p.key.currency1.toLowerCase())].sort((a,b)=>a-b).join(':')).sort();
      assert.deepEqual(actual,expected.included,`sample=${sample}, hops=${hops}, wrap=${wrap}`);
      assert.ok(result.depths.every(d=>d===100n));assert.ok(result.depthStates.every(s=>s===1));
    }
  }
});

test('disconnected endpoints do not probe pairs among 44 unrelated intermediates; failures grow safely',async()=>{
  const {artifacts}=await build;const e=await localVM(artifacts);const candidate=await e.deploy('LegacyCandidatePools');
  const coins=Array.from({length:46},(_,i)=>'0x'+(100+i).toString(16).padStart(40,'0'));
  const req={tokenIn:coins[0],tokenOut:coins[1],intermediates:coins.slice(2),maxHops:4n,wrappedNative:ZERO,
    v2Sources:[{factory:OTHER}],v3Sources:[],v4Sources:[]};
  const found=await e.call(candidate,'findCandidates',[req]);
  assert.equal(found.hasRoute,false);assert.equal(found.discoveryComplete,false);
  assert.equal(found.failures.length,2*coins.length-3);
  for(const f of found.failures)assert.ok([f.token0.toLowerCase(),f.token1.toLowerCase()].some(c=>c===coins[0]||c===coins[1]));
  const direct=await e.call(candidate,'findCandidates',[{...req,maxHops:1n}]);assert.equal(direct.failures.length,1);
});

test('four-hop batched V4 preserves depths, source identity, Hook/fixed zero pools and legacy fallback',async()=>{
  const {artifacts}=await build;const e=await localVM(artifacts);
  const candidate=await e.deploy('LegacyCandidatePools'),manager=await e.deploy('MockV4DiscoveryManager');
  const view=await e.deploy('MockV4DiscoveryView',[manager.address]),legacy=await e.deploy('MockV4State');
  const coins=Array.from({length:5},(_,i)=>'0x'+(100+i).toString(16).padStart(40,'0'));
  const ordinary={fee:500,tickSpacing:10,hooks:ZERO},hooked={fee:3000,tickSpacing:60,hooks:OTHER};
  const empty={fee:100,tickSpacing:1,hooks:ZERO},missing={fee:10000,tickSpacing:200,hooks:ZERO};
  async function set(a,b,t,depth){
    const key={currency0:coins[a],currency1:coins[b],...t};
    await e.call(manager,'set',[key,123n,depth]);await e.call(legacy,'set',[key,123n]);await e.call(legacy,'setLiquidity',[key,depth]);return key;
  }
  for(let i=0;i<4;i++)await set(i,i+1,ordinary,100n+BigInt(i));
  const zeroKey=await set(0,1,empty,0n);
  await set(1,2,hooked,0n); // Must survive despite a zero active-liquidity read.
  await set(2,3,hooked,9876543210123456789n);
  const source={manager:manager.address,stateView:view.address,templates:[ordinary,hooked,empty,missing,ordinary]};
  const r={tokenIn:coins[0],tokenOut:coins[4],intermediates:coins.slice(1,4),maxHops:4n,wrappedNative:ZERO,
    v2Sources:[],v3Sources:[],v4Sources:[source,source]};
  const found=await e.call(candidate,'findCandidates',[r]);
  assert.equal(found.hasRoute,true);assert.equal(found.discoveryComplete,true);assert.equal(found.liquidityFiltered,true);
  assert.equal(found.pools.length,6);assert.ok(found.pools.every(p=>p.sourceIndex===0n));
  assert.deepEqual(found.depths,[100n,103n,101n,0n,102n,9876543210123456789n]);
  const reference=await e.call(candidate,'findCandidates',[{...r,v4Sources:[{...source,manager:legacy.address,stateView:legacy.address}]}]);
  assert.deepEqual(found.pools.map(p=>p.key),reference.pools.map(p=>p.key));assert.deepEqual(found.depths,reference.depths);
  for(const mode of [1n,2n,3n,4n]){
    await e.call(manager,'setBatchMode',[mode]);
    assert.deepEqual(await e.call(candidate,'findCandidates',[r]),found);
  }
  await e.call(manager,'setBatchMode',[0n]);
  const boundary={enabled:true,internalMarket:false,tokenIn:coins[0],tokenOut:coins[1],
    pool:{protocol:2,source:manager.address,reader:view.address,pool:ZERO,key:zeroKey,sourceIndex:0n},adapter:ZERO,data:'0x'};
  const fixed=await e.call(candidate,'findCandidatesWithFirstPool',[r,boundary]);
  assert.equal(fixed.hasRoute,true);assert.equal(fixed.pools[0].key.fee,empty.fee);assert.equal(fixed.depthStates[0],2);
  assert.equal(fixed.pools.filter(p=>p.key.currency0===coins[0]).length,1);
  const invalid=await e.call(candidate,'findCandidates',[{...r,v4Sources:[{...source,templates:[...source.templates,{...ordinary,tickSpacing:0}]}]}]);
  assert.equal(invalid.hasRoute,true);assert.equal(invalid.discoveryComplete,false);
  assert.deepEqual(invalid.pools,found.pools);assert.ok(invalid.failures.length>0);
  await e.call(manager,'setBatchMode',[4n]);await e.call(view,'setBrokenDepth',[true]);
  const failed=await e.call(candidate,'findCandidates',[r]);
  assert.equal(failed.hasRoute,true);assert.equal(failed.discoveryComplete,false);
  assert.ok(failed.depthStates.every(state=>state===3));assert.ok(failed.failures.length>0);
});

test('layered discovery budgets fixed boundaries and internal connectors without revisiting their outer tokens',async()=>{
  const e=await setup();const x=await e.deploy('MockToken',[0]),y=await e.deploy('MockToken',[0]);
  const first=await e.pool(e.a,e.usd),middle1=await e.pool(e.usd,x),middle2=await e.pool(x,e.b),last=await e.pool(e.b,y);
  await e.pool(e.a,e.b); // Cannot be used after consuming the fixed first leg.
  const describe=(p,t0,t1)=>({enabled:true,internalMarket:false,tokenIn:t0.address,tokenOut:t1.address,
    pool:{protocol:0,source:e.factory.address,reader:ZERO,pool:p.address,key:{currency0:[t0.address,t1.address].sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase()))[0],
      currency1:[t0.address,t1.address].sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase()))[1],fee:0,tickSpacing:0,hooks:ZERO},sourceIndex:0n},adapter:ZERO,data:'0x'});
  const a=describe(first,e.a,e.usd),b=describe(last,e.b,y);
  const req={tokenIn:e.a.address,tokenOut:y.address,intermediates:[x.address],maxHops:4n,wrappedNative:ZERO,v2Sources:[{factory:e.factory.address}],v3Sources:[],v4Sources:[]};
  const found=await e.call(e.candidate,'findCandidatesWithBoundaryPools',[req,a,b]);
  assert.equal(found.hasRoute,true);
  assert.deepEqual(found.pools.map(p=>p.pool.toLowerCase()).sort(),[first,middle1,middle2,last].map(p=>p.address.toLowerCase()).sort());
  const short=await e.call(e.candidate,'findCandidatesWithBoundaryPools',[{...req,maxHops:3n},a,b]);assert.equal(short.hasRoute,false);
  const internal={...a,internalMarket:true,adapter:OTHER,data:'0x1234'};
  const inner=await e.call(e.candidate,'findCandidatesWithInternal',[req,internal,b]);
  assert.equal(inner.hasRoute,true);assert.deepEqual(inner.pools.map(p=>p.pool.toLowerCase()).sort(),[middle1,middle2,last].map(p=>p.address.toLowerCase()).sort());
  const single=await e.call(e.candidate,'findCandidatesWithBoundaryPools',[{...req,tokenOut:e.usd.address,maxHops:1n},a,a]);
  assert.equal(single.hasRoute,true);assert.equal(single.pools.length,1);
});

test('only interior legs are fixed to the deepest pool; both endpoint legs still compete', async () => {
  const e = await setup();const out = await e.deploy('MockToken', [0]);
  const f2 = await e.deploy('MockFactory');const adapter2 = await e.deploy('UniswapV2Adapter', [e.main.address, f2.address]);
  async function p2(x, y, rx, ry) {
    const p = e.at('MockPair', await e.call(f2, 'createPair', [x.address, y.address]));
    await e.call(x, 'mint', [p.address, rx]);await e.call(y, 'mint', [p.address, ry]);await e.call(p, 'sync');return p;
  }
  await e.pool(e.a, e.usd);const middle = await e.pool(e.usd, e.b);await e.pool(e.b, out);
  const first = await p2(e.a, e.usd, 10n ** 22n, 2n * 10n ** 22n);
  const smallerMiddle = await p2(e.usd, e.b, 10n ** 22n, 3n * 10n ** 22n);
  const last = await p2(e.b, out, 10n ** 22n, 2n * 10n ** 22n);
  const candidates = await e.call(e.candidate, 'findCandidates', [{ tokenIn: e.a.address, tokenOut: out.address,
    intermediates: [e.usd.address, e.b.address], maxHops: 3n, wrappedNative: ZERO,
    v2Sources: [{ factory: e.factory.address }, { factory: f2.address }], v3Sources: [], v4Sources: [] }]);
  const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);const path = await e.deploy('PathQuoter', [e.main.address, fixed.address]);
  const r = { candidates, bindings: candidates.pools.map((p) => ({ adapter: p.source.toLowerCase() === f2.address.toLowerCase() ? adapter2.address : e.adapter.address,
    forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })), amount: 10n ** 17n,
    context: quoteContext };
  for (const fn of ['quoteBestExactInput', 'quoteBestExactOutput']) {
    const q = await e.call(path, fn, [r]);assert.equal(q.status, 0);
    const encoded = q.quote.plan.segments.flatMap((s) => s.segment.params.hopData).join('').toLowerCase();
    for (const p of [first, middle, last])assert.ok(encoded.includes(p.address.slice(2).toLowerCase()));
    assert.ok(!encoded.includes(smallerMiddle.address.slice(2).toLowerCase()));
  }
});

test('fee inverse is the minimal integer satisfying the specified net amount', async () => {
  const { artifacts } = await build; const e = await localVM(artifacts); const math = await e.deploy('MathHarness');
  for (const rate of [0n, 1n, 80n, 5000n, 9999n]) for (const n of [1n, 2n, 99n, 124n, 125n, 126n, 10001n, 10n ** 28n]) {
    const g = await e.call(math, 'gross', [n, rate]);
    const f = (x) => x === 0n ? 0n : (x * rate / 10000n);
    assert.ok(g - f(g) >= n); assert.ok(g - 1n - f(g - 1n) < n);
  }
});

test('endpoint pools use the deepest three per pair while explicit boundaries and fixed requotes keep the fourth', async () => {
  const e = await setup();const state = await e.deploy('MockV4State');const adapter = await e.deploy('MockV4QuoteAdapter');
  const [currency0, currency1] = [e.usd.address, e.a.address].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const templates = [{ fee: 3000, tickSpacing: 60, hooks: ZERO }, { fee: 500, tickSpacing: 10, hooks: OTHER },
    { fee: 10000, tickSpacing: 200, hooks: ZERO }, { fee: 75, tickSpacing: 1, hooks: ZERO }];
  for (let i = 0;i < templates.length;i++) {
    const key = { currency0, currency1, ...templates[i] };
    await e.call(state, 'set', [key, 1n]);await e.call(state, 'setLiquidity', [key, BigInt(400 - i * 100)]);
  }
  const candidates = await e.call(e.candidate, 'findCandidates', [{ tokenIn: e.usd.address, tokenOut: e.a.address, intermediates: [], maxHops: 1n,
    wrappedNative: ZERO, v2Sources: [], v3Sources: [], v4Sources: [{ manager: state.address, stateView: state.address, templates }] }]);
  assert.equal(candidates.pools.length, 4);
  const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);const path = await e.deploy('PathQuoter', [e.main.address, fixed.address]);
  const omitted = candidates.pools.find((p) => p.key.fee === 75), winner = candidates.pools.find((p) => p.key.fee === 500);
  const hop = (p) => encode('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)', [{ key: p.key, hookData: '0x' }]);
  const r = { candidates, bindings: candidates.pools.map(() => ({ adapter: adapter.address, forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })),
    amount: 10n ** 17n, context: quoteContext };
  const selected = prepareSearchRequest(r);
  assert.equal(selected.candidates.pools.length, 3);assert.equal(selected.depthFiltered,true);assert.ok(!selected.candidates.pools.includes(omitted));
  const boundary = { enabled: true, internalMarket: false, tokenIn: e.usd.address, tokenOut: e.a.address, pool: omitted, adapter: ZERO, data: '0x' };
  for (const [fn, requote] of [['quoteBestExactInput', 'requoteFixedExactInput'], ['quoteBestExactOutput', 'requoteFixedExactOutput']]) {
    const q = await e.call(path, fn, [r]);assert.equal(q.status, 0);assert.equal(q.depthFiltered, true);assert.equal(q.evaluationComplete, true);
    assert.equal(q.quote.plan.segments[0].segment.params.hopData[0], hop(winner));
    for (const position of ['first', 'last']) {
      const fixedResult = await e.call(path, fn, [{ ...r, candidates: { ...candidates, [position]: boundary } }]);
      assert.equal(fixedResult.status, 0);assert.equal(fixedResult.quote.plan.segments[0].segment.params.hopData[0], hop(omitted));
      const refreshed = await e.call(fixed, requote, [fixedResult.quote.plan, r.amount * 2n, quoteContext]);
      assert.equal(refreshed.plan.segments[0].segment.params.hopData[0], hop(omitted));
    }
  }
  // Equal depth preserves input order, independently for each currency pair.
  const tied = candidates.pools.map((p) => ({ ...p, key: { ...p.key } }));
  for (const p of tied) await e.call(state, 'setLiquidity', [p.key, 100n]);
  const other = { ...tied[0], key: { ...tied[0].key, currency1: e.b.address } };
  await e.call(state, 'setLiquidity', [other.key, 1000n]);
  const ties = prepareSearchRequest({...r,candidates:{...candidates,pools:[...tied,other],depths:[100n,100n,100n,100n,1000n],depthStates:[1,1,1,1,1]},bindings:Array(5).fill(r.bindings[0])});
  assert.deepEqual(ties.candidates.pools,[...tied.slice(0,3),other]);
});

test('three-hop discovery removes disconnected branches and deduplicates factories', async () => {
  const e = await setup(); const c = await e.deploy('MockToken', [0]); const unused = await e.deploy('MockToken', [0]);
  const p1 = await e.pool(e.a, e.usd), p2 = await e.pool(e.usd, e.b), p3 = await e.pool(e.b, c);
  await e.pool(e.usd, unused);
  const r = { tokenIn: e.a.address, tokenOut: c.address, intermediates: [e.usd.address, e.b.address, unused.address], maxHops: 3n,
    wrappedNative: ZERO, v2Sources: [{ factory: e.factory.address }, { factory: e.factory.address }], v3Sources: [], v4Sources: [] };
  const found = await e.call(e.candidate, 'findCandidates', [r]);
  assert.equal(found.hasRoute, true);assert.equal(found.discoveryComplete, true);
  assert.deepEqual(found.pools.map((p) => p.pool.toLowerCase()).sort(), [p1, p2, p3].map((p) => p.address.toLowerCase()).sort());
  const short = await e.call(e.candidate, 'findCandidates', [{ ...r, maxHops: 2n }]);
  assert.equal(short.hasRoute, false);assert.equal(short.pools.length, 0);
});

test('V4 identical PoolIds in different Managers remain separate and empty liquidity is not pruned', async () => {
  const e = await setup();const state = await e.deploy('MockV4State');const m2 = await e.deploy('MockV4State');
  const [a, b] = [e.a.address, e.b.address].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
  const key = { currency0: a, currency1: b, fee: 8388608, tickSpacing: 60, hooks: OTHER };
  await e.call(state, 'set', [key, 1n]);
  const template = { fee: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks };
  const r = { tokenIn: a, tokenOut: b, intermediates: [], maxHops: 1n, wrappedNative: ZERO, v2Sources: [], v3Sources: [],
    v4Sources: [{ manager: state.address, stateView: state.address, templates: [template, template] }, { manager: m2.address, stateView: state.address, templates: [template] }] };
  const result = await e.call(e.candidate, 'findCandidates', [r]); assert.equal(result.pools.length, 2);
});

test('fixed last leg keeps the original endpoints and adds its connector without an intermediate hint', async () => {
  const e = await setup();const first = await e.pool(e.usd, e.b);const last = await e.pool(e.b, e.a);
  // USDT -> B -> A: the request and fixed leg deliberately have different inputs.
  const [c0, c1] = [e.b.address, e.a.address].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
  const boundary = { enabled: true, internalMarket: false, tokenIn: e.b.address, tokenOut: e.a.address,
    pool: { protocol: 0, source: e.factory.address, reader: ZERO, pool: last.address,
      key: { currency0: c0, currency1: c1, fee: 0, tickSpacing: 0, hooks: ZERO }, sourceIndex: 0n }, adapter: ZERO, data: '0x' };
  const req = { tokenIn: e.usd.address, tokenOut: e.a.address, intermediates: [], maxHops: 2n,
    wrappedNative: ZERO, v2Sources: [{ factory: e.factory.address }], v3Sources: [], v4Sources: [] };
  const found = await e.call(e.candidate, 'findCandidatesWithLastPool', [req, boundary]);
  assert.equal(found.hasRoute, true);assert.equal(found.tokenIn.toLowerCase(), e.usd.address.toLowerCase());
  assert.equal(found.tokenOut.toLowerCase(), e.a.address.toLowerCase());
  assert.ok(found.currencies.map((a) => a.toLowerCase()).includes(e.b.address.toLowerCase()));
  assert.deepEqual(found.pools.map((p) => p.pool.toLowerCase()).sort(), [first, last].map((p) => p.address.toLowerCase()).sort());
  const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);const path = await e.deploy('PathQuoter', [e.main.address, fixed.address]);
  const search = { candidates: found, bindings: found.pools.map(() => ({ adapter: e.adapter.address, forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })),
    amount: 10n ** 17n, context: quoteContext };
  for (const fn of ['quoteBestExactInput', 'quoteBestExactOutput']) {
    const result = await e.call(path, fn, [search]);assert.equal(result.status, 0);
    const segments = result.quote.plan.segments;
    assert.equal(segments[0].segment.params.tokens[0].toLowerCase(), e.usd.address.toLowerCase());
    const final = segments.at(-1).segment.params;
    assert.equal(final.tokens.at(-1).toLowerCase(), e.a.address.toLowerCase());
    assert.equal(final.hopData.at(-1), encode('address', [last.address]));
  }
  const tooShort = await e.call(e.candidate, 'findCandidatesWithLastPool', [{ ...req, maxHops: 1n }, boundary]);
  assert.equal(tooShort.hasRoute, false);
  await rejectsError(() => e.call(e.candidate, 'findCandidatesWithLastPool', [req, { ...boundary, tokenOut: e.b.address, tokenIn: e.a.address }]), e.candidate, 'InvalidAdapterData');
});

test('discovery filters zero-active-liquidity V4 without hooks; fixed requotes retain explicit access', async () => {
  const e = await setup();const state = await e.deploy('MockV4State');const adapter = await e.deploy('MockV4QuoteAdapter');
  const [currency0, currency1] = [e.usd.address, e.a.address].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
  const templates = [{ fee: 75, tickSpacing: 1, hooks: ZERO }, { fee: 500, tickSpacing: 10, hooks: OTHER }, { fee: 3000, tickSpacing: 60, hooks: ZERO }];
  for (const t of templates) { const k = { currency0, currency1, ...t };await e.call(state, 'set', [k, 1n]);if (t.fee === 3000) await e.call(state, 'setLiquidity', [k, 100n]); }
  const candidates = await e.call(e.candidate, 'findCandidates', [{ tokenIn: e.usd.address, tokenOut: e.a.address, intermediates: [], maxHops: 1n,
    wrappedNative: ZERO, v2Sources: [], v3Sources: [], v4Sources: [{ manager: state.address, stateView: state.address, templates }] }]);
  assert.equal(candidates.pools.length, 2);
  const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);const path = await e.deploy('PathQuoter', [e.main.address, fixed.address]);
  const r = { candidates, bindings: candidates.pools.map(() => ({ adapter: adapter.address, forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })),
    amount: 10n ** 17n, context: quoteContext };
  const hop = (p) => encode('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)', [{ key: p.key, hookData: '0x' }]);
  const selected = candidates.pools.find((p) => p.key.fee === 500);
  const skipped = { ...selected, key: { currency0, currency1, ...templates[0] } };
  for (const [fn, requote] of [['quoteBestExactInput', 'requoteFixedExactInput'], ['quoteBestExactOutput', 'requoteFixedExactOutput']]) {
    const q = await e.call(path, fn, [r]);assert.equal(q.status, 0);assert.equal(q.liquidityFiltered, true);assert.equal(q.evaluationComplete, true);
    assert.equal(q.quote.plan.segments[0].segment.params.hopData[0], hop(selected));
    // An explicitly fixed route is still quoted exactly as provided, without automatic selection.
    const plan = { ...q.quote.plan, segments: q.quote.plan.segments.map((s) => ({ ...s, segment: { ...s.segment, params: { ...s.segment.params, hopData: [hop(skipped)] } } })) };
    const refreshed = await e.call(fixed, requote, [plan, r.amount, quoteContext]);
    assert.equal(refreshed.plan.segments[0].segment.params.hopData[0], hop(skipped));
  }
});

test('V3 zero liquidity is removed during discovery while fixed routes remain quotable', async () => {
  const e = await setup();const factory = await e.deploy('MockV3Factory');
  const empty = e.at('MockV3Pool', await e.call(factory, 'createPool', [e.usd.address, e.a.address, 500]));
  const liquid = e.at('MockV3Pool', await e.call(factory, 'createPool', [e.usd.address, e.a.address, 3000]));
  await e.call(empty, 'setLiquidity', [0n]);await e.call(liquid, 'setLiquidity', [100n]);
  const candidates = await e.call(e.candidate, 'findCandidates', [{ tokenIn: e.usd.address, tokenOut: e.a.address, intermediates: [], maxHops: 1n,
    wrappedNative: ZERO, v2Sources: [], v3Sources: [{ factory: factory.address, feeTiers: [500, 3000] }], v4Sources: [] }]);
  assert.equal(candidates.pools.length, 1);
  const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);const path = await e.deploy('PathQuoter', [e.main.address, fixed.address]);
  const adapter = await e.deploy('MockCallbackAdapter', [e.main.address]);
  const r = { candidates, bindings: candidates.pools.map(() => ({ adapter: adapter.address, forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })),
    amount: 10n ** 17n, context: quoteContext };
  assert.equal(prepareSearchRequest(r).candidates.pools.length,1);
  for (const [fn, requote] of [['quoteBestExactInput', 'requoteFixedExactInput'], ['quoteBestExactOutput', 'requoteFixedExactOutput']]) {
    const q = await e.call(path, fn, [r]);assert.equal(q.status, 0);assert.equal(q.liquidityFiltered, true);
    const fixedEmpty = { ...q.quote.plan, segments: q.quote.plan.segments.map((s) => ({ ...s, segment: { ...s.segment, params: { ...s.segment.params, hopData: [encode('address,uint24', [empty.address, 500])] } } })) };
    const refreshed = await e.call(fixed, requote, [fixedEmpty, r.amount, quoteContext]);
    assert.equal(refreshed.plan.segments[0].segment.params.hopData[0], encode('address,uint24', [empty.address, 500]));
  }
});

test('V4 multi-hop EO preserves forward pool order for the Router reverse traversal', async () => {
  const e = await setup();const state = await e.deploy('MockV4State');const router = await e.deploy('MockV4PathRouter');
  const adapter = await e.deploy('UniswapV4Adapter', [e.main.address, state.address, router.address, e.factory.address]);
  const tokens = [e.usd.address, e.b.address, e.a.address];const hopData = [];
  for (let i = 0;i < 2;i++) {
    const [currency0, currency1] = tokens.slice(i, i + 2).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    const key = { currency0, currency1, fee: i === 0 ? 500 : 8388608, tickSpacing: i === 0 ? 10 : 8, hooks: i === 0 ? ZERO : OTHER };
    await e.call(router, 'setPool', [key]);
    hopData.push(encode('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)', [{ key, hookData: '0x' }]));
  }
  const params = { tokens, hopData, recipient: OTHER, context: '0x' }, amount = 10n ** 16n;
  const ei = await e.call(adapter, 'quoteExactInput', [params, amount]);assert.equal(ei.amountOutReceived, amount * 2n);
  const eo = await e.call(adapter, 'quoteExactOutput', [params, amount]);assert.equal(eo.amountInSpent, amount * 2n);assert.equal(eo.amountOutReceived, amount);
});

test('V4 EO rejects an unfillable last pool before the combined quote; hooks bypass that shortcut', async () => {
  const e = await setup();const state = await e.deploy('MockV4State');const router = await e.deploy('MockV4PathRouter');
  const adapter = await e.deploy('UniswapV4Adapter', [e.main.address, state.address, router.address, e.factory.address]);
  const tokens = [e.usd.address, e.b.address, e.a.address];
  for (const hooks of [ZERO, OTHER]) {
    const hopData = [];
    for (let i = 0;i < 2;i++) {
      const [currency0, currency1] = tokens.slice(i, i + 2).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      const key = { currency0, currency1, fee: 500, tickSpacing: 10, hooks: i === 0 ? hooks : ZERO };
      await e.call(router, 'setPool', [key]);
      hopData.push(encode('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)', [{ key, hookData: '0x' }]));
    }
    const params = { tokens, hopData, recipient: OTHER, context: '0x' }, amount = 10n ** 16n;
    await e.call(router, 'setPartialLast', [false]);
    assert.equal((await e.call(adapter, 'quoteExactOutput', [params, amount])).amountOutReceived, amount);
    await e.call(router, 'setPartialLast', [true]);
    await assert.rejects(() => e.call(adapter, 'quoteExactOutput', [params, amount]), (error) => {
      const failure = decodeErrorResult({ abi: [...adapter.abi, ...router.abi], data: error.data });
      assert.equal(failure.errorName, hooks === ZERO ? 'InsufficientOutput' : 'CombinedQuoteReached');
      if (hooks === ZERO) assert.deepEqual(failure.args, [amount / 2n, amount]);
      return true;
    });
  }
});

test('V2 exact input pays pair directly, charges once, and leaves preexisting Executor assets', async () => {
  const e = await setup();const p = await e.pool(e.usd, e.a);await e.fund(e.usd);
  await e.call(e.usd, 'mint', [e.main.address, 77n]);await e.call(e.a, 'mint', [e.main.address, 88n]);
  const amount = 10n ** 18n, s = segment(e.adapter.address, [e.usd.address, e.a.address], [p]);
  const q = await e.call(e.adapter, 'quoteExactInput', [s.params, amount - amount * 80n / 10000n]);
  const result = await e.call(e.main, 'swapExactInput', [request(e.usd.address, e.a.address, amount, q.amountOutReceived, [step(s, amount)], 0n)]);
  assert.equal(result.inputDebited, amount);assert.equal(result.feeReceived, amount * 80n / 10000n);
  assert.equal(result.amountOutReceived, q.amountOutReceived);
  assert.equal(await e.call(e.usd, 'balanceOf', [e.main.address]), 77n);
  assert.equal(await e.call(e.a, 'balanceOf', [e.main.address]), 88n);
  assert.equal(await e.call(e.a, 'balanceOf', [e.adapter.address]), 0n);
});

test('fee-token endpoints are exempt even with an ordinary token in the middle', async () => {
  const e = await setup();const p1 = await e.pool(e.usd, e.a), p2 = await e.pool(e.a, e.weth);await e.fund(e.usd);
  const amount = 10n ** 17n, s = segment(e.adapter.address, [e.usd.address, e.a.address, e.weth.address], [p1, p2]);
  const q = await e.call(e.adapter, 'quoteExactInput', [s.params, amount]);
  const result = await e.call(e.main, 'swapExactInput', [request(e.usd.address, e.weth.address, amount, q.amountOutReceived, [step(s, amount)])]);
  assert.equal(result.feeReceived, 0n);assert.equal(result.inputDebited, amount);assert.equal(result.amountOutReceived, q.amountOutReceived);
});

test('taxed output exact-output uses net target and never prepays the user ceiling', async () => {
  const e = await setup();const p = await e.pool(e.usd, e.a);await e.fund(e.usd);await e.call(e.a, 'setTax', [500]);
  const loss = encode('(uint16 fundingBps,uint16[] outputBps,uint16[] paymentBps)', [{ fundingBps: 0, outputBps: [500], paymentBps: [0] }]);
  const s = segment(e.adapter.address, [e.usd.address, e.a.address], [p], OTHER, loss), target = 10n ** 16n;
  const q = await e.call(e.adapter, 'quoteExactOutput', [s.params, target]);
  const maximum = q.amountInSpent * 2n;
  const result = await e.call(e.main, 'swapExactOutput', [request(e.usd.address, e.a.address, target, maximum, [step(s, q.amountInSpent, target)], 0n)]);
  assert.ok(result.amountOutReceived >= target);assert.ok(result.inputDebited < maximum);
  assert.equal(result.inputRefundReceived, 0n);
  assert.equal(result.inputDebited - result.feeReceived, q.amountInSpent);
});

test('an arbitrary adapter cannot exceed the active callback budget; all payment is rolled back', async () => {
  const e = await setup();const evil = await e.deploy('MockCallbackAdapter', [e.main.address]);await e.fund(e.usd);
  await e.call(evil, 'configure', [1n, false]);
  const s = segment(evil.address, [e.usd.address, e.weth.address], [{ address: e.factory.address }]);
  const before = await e.call(e.usd, 'balanceOf', [USER]);
  await rejectsError(() => e.call(e.main, 'swapExactInput', [request(e.usd.address, e.weth.address, 100n, 1n, [step(s, 100n)])]), e.main, 'InputLimitExceeded');
  assert.equal(await e.call(e.usd, 'balanceOf', [USER]), before);
  assert.equal(await e.call(e.usd, 'balanceOf', [evil.address]), 0n);
});

test('EO exposes funding/output deductions without committing funds; fixed requote can satisfy the net target', async () => {
  for (const inputTax of [false, true]) {
    const e = await setup();const p = await e.pool(e.usd, e.weth);await e.fund(e.usd);
    await e.call(inputTax ? e.usd : e.weth, 'setTax', [500]);
    const s = segment(e.adapter.address, [e.usd.address, e.weth.address], [p]), target = 10n ** 16n;
    const q = await e.call(e.adapter, 'quoteExactOutput', [s.params, target]);
    const before = await e.call(e.usd, 'balanceOf', [USER]);
    await assert.rejects(() => e.call(e.main, 'swapExactOutput', [request(e.usd.address, e.weth.address, target, q.amountInSpent * 2n, [step(s, q.amountInSpent, target)])]), (error) => {
      const decoded = decodeErrorResult({ abi: e.adapter.abi, data: error.data });
      assert.equal(decoded.errorName, 'TransferAmountMismatch');
      assert.equal(decoded.args[2], inputTax ? 0 : 1);assert.equal(decoded.args[3], 0n);
      assert.ok(decoded.args[5] > decoded.args[6]);return true;
    });
    assert.equal(await e.call(e.usd, 'balanceOf', [USER]), before);
    s.params.context = encode('(uint16 fundingBps,uint16[] outputBps,uint16[] paymentBps)', [{ fundingBps: inputTax ? 500 : 0, outputBps: [inputTax ? 0 : 500], paymentBps: [0] }]);
    const refined = await e.call(e.adapter, 'quoteExactOutput', [s.params, target]);
    const executed = await e.call(e.main, 'swapExactOutput', [request(e.usd.address, e.weth.address, target, refined.amountInSpent * 2n, [step(s, refined.amountInSpent, target)])]);
    assert.ok(executed.amountOutReceived >= target);assert.equal(executed.inputDebited, refined.amountInSpent);
  }
});

test('callback is closed outside execution and forged output is rejected atomically', async () => {
  const e = await setup();await rejectsError(() => e.call(e.main, 'payActiveSegment', [1n]), e.main, 'InvalidCallback');
  const evil = await e.deploy('MockCallbackAdapter', [e.main.address]);await e.fund(e.usd);await e.call(evil, 'configure', [0n, true]);
  const s = segment(evil.address, [e.usd.address, e.weth.address], [{ address: e.factory.address }]);
  const before = await e.call(e.usd, 'balanceOf', [USER]);
  await rejectsError(() => e.call(e.main, 'swapExactInput', [request(e.usd.address, e.weth.address, 100n, 1n, [step(s, 100n)])]), e.main, 'AdapterResultMismatch');
  assert.equal(await e.call(e.usd, 'balanceOf', [USER]), before);
});

test('an attacker cannot select another payer or use another account allowance', async () => {
  const e = await setup();await e.fund(e.usd);const p = await e.pool(e.usd, e.a);
  const s = segment(e.adapter.address, [e.usd.address, e.a.address], [p]);
  const before = await e.call(e.usd, 'balanceOf', [USER]);
  await assert.rejects(() => e.call(e.main, 'swapExactInput', [request(e.usd.address, e.a.address, 100n, 1n, [step(s, 100n)], 0n)], { from: OTHER }));
  assert.equal(await e.call(e.usd, 'balanceOf', [USER]), before);
});

test('candidate -> path -> fixed requote -> Executor agrees for both EI and EO', async () => {
  for (const eo of [false, true]) {
    const e = await setup();await e.pool(e.usd, e.a);await e.pool(e.a, e.weth);await e.fund(e.usd);
    const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);const path = await e.deploy('PathQuoter', [e.main.address, fixed.address]);
    const c = await e.call(e.candidate, 'findCandidates', [{ tokenIn: e.usd.address, tokenOut: e.weth.address, intermediates: [e.a.address], maxHops: 2n,
      wrappedNative: ZERO, v2Sources: [{ factory: e.factory.address }], v3Sources: [], v4Sources: [] }]);
    const amount = 10n ** 16n;
    const r = { candidates: c, bindings: c.pools.map(() => ({ adapter: e.adapter.address, forwardHookData: '0x', reverseHookData: '0x', forwardContext: '0x', reverseContext: '0x' })),
      amount, context: quoteContext };
    const q = await e.call(path, eo ? 'quoteBestExactOutput' : 'quoteBestExactInput', [r]);
    assert.equal(q.status, 0);assert.equal(q.quote.plan.segments.length, 1);assert.equal(q.quote.plan.segments[0].segment.params.tokens.length, 3);
    const again = await e.call(fixed, eo ? 'requoteFixedExactOutput' : 'requoteFixedExactInput', [q.quote.plan, amount, quoteContext]);
    assert.equal(again.amountIn, q.quote.amountIn);assert.equal(again.amountOut, q.quote.amountOut);
    const executed = await e.call(e.main, eo ? 'swapExactOutput' : 'swapExactInput', [{ tokenIn: e.usd.address, tokenOut: e.weth.address, recipient: OTHER, amount,
      limit: eo ? again.amountIn * 2n : again.amountOut, plan: again.plan }]);
    assert.equal(executed.amountOutReceived, again.amountOut);assert.equal(executed.amountInSpent, again.amountIn);
  }
});

test('fixed middle fee splits the route and is charged once before the second segment', async () => {
  const e = await setup();const p1 = await e.pool(e.a, e.usd), p2 = await e.pool(e.usd, e.b);await e.fund(e.a);
  const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);
  const plan = { segments: [step(segment(e.adapter.address, [e.a.address, e.usd.address], [p1]), 0n), step(segment(e.adapter.address, [e.usd.address, e.b.address], [p2]), 0n)], feeNode: 1n };
  const q = await e.call(fixed, 'requoteFixedExactOutput', [plan, 10n ** 16n, quoteContext]);
  const result = await e.call(e.main, 'swapExactOutput', [{ tokenIn: e.a.address, tokenOut: e.b.address, recipient: OTHER, amount: 10n ** 16n, limit: q.amountIn * 2n, plan: q.plan }]);
  assert.ok(result.amountOutReceived >= 10n ** 16n);assert.equal(result.feeReceived, q.feeAmount);assert.equal(result.inputDebited, q.amountIn);
});

test('no fee currency on the main route is exempt and a forged fee anchor is rejected', async () => {
  for(const eo of [false,true]){
    const e=await setup();const pool=await e.pool(e.a,e.b);await e.fund(e.a);
    const fixed=await e.deploy('FixedRouteQuoter',[e.main.address]);
    const plan={segments:[step(segment(e.adapter.address,[e.a.address,e.b.address],[pool]),0n)],feeNode:MAX};
    const amount=10n**16n,fn=eo?'requoteFixedExactOutput':'requoteFixedExactInput';
    const q=await e.call(fixed,fn,[plan,amount,quoteContext]);assert.equal(q.feeAmount,0n);
    const req={tokenIn:e.a.address,tokenOut:e.b.address,recipient:OTHER,amount,limit:eo?q.amountIn:q.amountOut,plan:q.plan};
    const result=await e.call(e.main,eo?'swapExactOutput':'swapExactInput',[req]);
    assert.equal(result.feeReceived,0n);assert.equal(result.amountInSpent,q.amountIn);assert.equal(result.amountOutReceived,q.amountOut);
    await rejectsError(()=>e.call(fixed,fn,[{...plan,feeNode:0n},amount,quoteContext]),fixed,'InvalidFeePlan');
    await rejectsError(()=>e.call(e.main,eo?'swapExactOutput':'swapExactInput',[{...req,plan:{...q.plan,feeNode:0n}}]),e.main,'InvalidFeePlan');
  }
});

test('combined identity pages preserve depth results, verify full V4 ids and isolate hostile getters', async () => {
  const e=await setup(), candidate=await e.deploy('CandidatePools'), pair=await e.pool(e.a,e.b);
  const tokens=[e.a.address,e.b.address].sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase()));
  const v3=await e.deploy('MockIdentityV3',tokens), manager=await e.deploy('MockV4DiscoveryManager');
  const keys=await e.deploy('MockPoolKeys'), bad=await e.deploy('MockDepthFailure');
  const key={currency0:ZERO,currency1:OTHER,fee:500,tickSpacing:10,hooks:ZERO};
  const id=keccak256(encode('address,address,uint24,int24,address',[ZERO,OTHER,500,10,ZERO]));
  await e.call(keys,'set',[key]);await e.call(manager,'set',[key,1n<<96n,1234n]);
  const word=a=>'0x'+a.slice(2).padStart(64,'0');
  const valid=[{protocol:0,source:ZERO,reader:ZERO,id:word(pair.address)},
    {protocol:1,source:ZERO,reader:ZERO,id:word(v3.address)}, {protocol:2,source:manager.address,reader:keys.address,id}];
  const jobs=[{protocol:0,source:ZERO,ids:[word(pair.address)]},{protocol:2,source:manager.address,ids:[id]}];
  const snapshots=[(await e.call(candidate,'readV2Snapshots',[[pair.address]]))[0],
    (await e.call(candidate,'readV3Snapshots',[[v3.address]]))[0],(await e.call(candidate,'readV4Snapshots',[manager.address,[id]]))[0]];
  const page=await e.call(candidate,'readPoolPage',[jobs,valid,0n,0n,0n]);
  assert.equal(page.snapshots.done,true);assert.equal(page.nextIdentity,3n);
  assert.deepEqual(page.identities.map(r=>r.snapshot),snapshots);
  assert.deepEqual(page.snapshots.values,[snapshots[0],snapshots[2]]);
  assert.ok(page.identities.every(r=>r.valid));assert.equal(page.identities[0].source,e.factory.address);
  assert.equal(page.identities[1].key.fee,500);assert.deepEqual(page.identities[2].key,key);
  assert.deepEqual((await e.call(candidate,'readPoolPage',[jobs,[],0n,0n,0n])).snapshots.values,page.snapshots.values);
  const corrupt=id.slice(0,-2)+(id.endsWith('ff')?'00':'ff'); // same bytes25 lookup, different full id
  for(const mode of [0n,1n,2n,3n,4n]) {
    await e.call(bad,'setMode',[mode]);
    const queries=[{...valid[0],id:word(bad.address)},{...valid[2],reader:bad.address},{...valid[2],id:corrupt},...valid];
    const p=await e.call(candidate,'readPoolPage',[[],queries,0n,0n,0n],{gasLimit:3_000_000n});
    assert.deepEqual(p.identities.map(r=>r.valid),[false,false,false,true,true,true]);
    assert.deepEqual(p.identities.slice(3).map(r=>r.snapshot),snapshots);
  }
  await e.call(bad,'setMode',[3n]);
  const brokenManager=await e.call(candidate,'readPoolPage',[[],[{...valid[2],source:bad.address},valid[2]],0n,0n,0n],{gasLimit:1_000_000n});
  assert.deepEqual(brokenManager.identities.map(r=>r.snapshot.state),[3,1]);
  // A small budget resumes identities and known snapshots without omission/duplication.
  const many=Array.from({length:60},(_,i)=>valid[i%3]);let cursor=0n,job=0n,index=0n,done=false,calls=0;const rows=[],values=[];
  while(!done){
    const p=await e.call(candidate,'readPoolPage',[jobs,many,cursor,job,index],{gasLimit:1_000_000n});
    assert.ok(p.nextIdentity>cursor||p.snapshots.values.length||p.snapshots.done);assert.ok(++calls<100);
    rows.push(...p.identities);values.push(...p.snapshots.values);cursor=p.nextIdentity;job=p.snapshots.nextJob;index=p.snapshots.nextIndex;done=p.snapshots.done;
  }
  assert.ok(calls>1);assert.equal(rows.length,60);assert.deepEqual(values,page.snapshots.values);
  assert.deepEqual(rows.map(r=>r.snapshot),many.map((_,i)=>snapshots[i%3]));
  const low=await e.call(candidate,'readPoolPage',[[],valid,0n,0n,0n],{gasLimit:250_000n});
  assert.equal(low.nextIdentity,0n);assert.equal(low.snapshots.done,false);
  for(const args of [[[],valid,4n,0n,0n],[jobs,valid,0n,3n,0n],[[{protocol:3,source:ZERO,ids:[]}],[],0n,0n,0n]])
    await rejectsError(()=>e.call(candidate,'readPoolPage',args),candidate,'InvalidSnapshotCursor');
});

test('snapshot reads match depth batches and decode packed V4 price, signed tick and directional fees', async () => {
  const e = await setup(), pair = await e.pool(e.a,e.b), bad = await e.deploy('MockDepthFailure');
  const v3 = await e.deploy('MockV3Pool',[e.a.address,e.b.address]);
  e.candidate = await e.deploy('CandidatePools');
  const manager = await e.deploy('MockV4DiscoveryManager');
  const key = { currency0: ZERO,currency1: OTHER,fee: 500,tickSpacing: 10,hooks: ZERO };
  const id = keccak256(encode('address,address,uint24,int24,address',[key.currency0,key.currency1,key.fee,key.tickSpacing,key.hooks]));
  const price = 1n << 96n, depth = 123456789n, tick = -123n, pf = 500n | (300n << 12n), lp = 600n;
  await e.call(manager,'set',[key,price,depth]);
  await e.call(manager,'setSlot0',[id,price | ((tick & ((1n<<24n)-1n))<<160n) | (pf<<184n) | (lp<<208n)]);
  const s = (await e.call(e.candidate,'readV4Snapshots',[manager.address,[id,id]]))[0];
  assert.deepEqual(s,{depth,state:1,data:price | ((tick & ((1n<<24n)-1n))<<160n) | (pf<<184n) | (lp<<208n)});
  const v2 = (await e.call(e.candidate,'readV2Snapshots',[[pair.address,ZERO,pair.address]]));
  assert.equal(v2[0].data & ((1n<<112n)-1n),10n**24n);assert.equal(v2[0].data>>112n,10n**24n);assert.equal(v2[1].state,0);assert.deepEqual(v2[0],v2[2]);
  assert.equal((await e.call(e.candidate,'readV3Snapshots',[[v3.address]]))[0].data,1n);
  for(const mode of [0n,1n,2n,3n]) {
    await e.call(bad,'setMode',[mode]);
    assert.equal((await e.call(e.candidate,'readV2Snapshots',[[bad.address]]))[0].state,3);
    assert.equal((await e.call(e.candidate,'readV3Snapshots',[[bad.address]]))[0].state,3);
  }
  for(const mode of [1n,2n,3n]) {
    await e.call(manager,'setBatchMode',[mode]);
    assert.deepEqual((await e.call(e.candidate,'readV4Snapshots',[manager.address,[id,id]])).map(s=>s.state),[3,3]);
  }
  assert.deepEqual(await e.call(e.candidate,'readV4Snapshots',[ZERO,[]]),[]);
});

test('gas-aware snapshot pages continue mixed protocols without omissions and isolate hostile pools', async () => {
  const e=await setup(),pair=await e.pool(e.a,e.b),v3=await e.deploy('MockV3Pool',[e.a.address,e.b.address]);
  e.candidate = await e.deploy('CandidatePools');
  const manager=await e.deploy('MockV4DiscoveryManager'),bad=await e.deploy('MockDepthFailure');
  await e.call(bad,'setMode',[3n]);
  const key={currency0:ZERO,currency1:OTHER,fee:500,tickSpacing:10,hooks:ZERO};
  const id=keccak256(encode('address,address,uint24,int24,address',[ZERO,OTHER,500,10,ZERO]));
  await e.call(manager,'set',[key,1n<<96n,1234n]);
  const addresses=[pair.address,ZERO,bad.address,...Array(140).fill(pair.address)];
  const v3s=[v3.address,bad.address,ZERO,...Array(140).fill(v3.address)];
  const ids=[...Array(210).fill(id),`0x${'01'.repeat(32)}`];
  const word=a=>'0x'+a.slice(2).padStart(64,'0');
  const jobs=[{protocol:0,source:ZERO,ids:addresses.map(word)},{protocol:1,source:ZERO,ids:[]},
    {protocol:1,source:ZERO,ids:v3s.map(word)},{protocol:2,source:manager.address,ids}];
  const expected=[...await e.call(e.candidate,'readV2Snapshots',[addresses]),...await e.call(e.candidate,'readV3Snapshots',[v3s]),
    ...await e.call(e.candidate,'readV4Snapshots',[manager.address,ids])];
  const counts=[];
  for(const gasLimit of [1_000_000n,3_000_000n,12_000_000n]){
    let j=0n,i=0n,done=false,calls=0;const values=[];
    while(!done){
      const page=await e.call(e.candidate,'readSnapshotPage',[jobs,j,i],{gasLimit});
      assert.ok(page.values.length>0||page.done);
      assert.ok(page.nextJob>j||page.nextJob===j&&page.nextIndex>i);assert.ok(++calls<100);
      values.push(...page.values);j=page.nextJob;i=page.nextIndex;done=page.done;
    }
    assert.deepEqual(values,expected);counts.push(calls);
  }
  assert.ok(counts[0]>counts[2]);assert.equal(counts[2],1);
  console.log('snapshot pages at 1M/3M/12M gas:',counts);
  const low=await e.call(e.candidate,'readSnapshotPage',[jobs,0n,0n],{gasLimit:300_000n});
  assert.equal(low.done,false);assert.equal(low.values.length,0);assert.equal(low.nextJob,0n);assert.equal(low.nextIndex,0n);
  const empty=await e.call(e.candidate,'readSnapshotPage',[[],0n,0n]);assert.equal(empty.done,true);
  await rejectsError(()=>e.call(e.candidate,'readSnapshotPage',[jobs,999n,0n]),e.candidate,'InvalidSnapshotCursor');
});

test('snapshot versus depth local EVM gas and return size benchmark', async () => {
  const e = await setup(), pair = await e.pool(e.a,e.b), v3 = await e.deploy('MockV3Pool',[e.a.address,e.b.address]);
  e.candidate = await e.deploy('CandidatePools');
  const manager = await e.deploy('MockV4DiscoveryManager');
  const key = {currency0:ZERO,currency1:OTHER,fee:500,tickSpacing:10,hooks:ZERO};
  const id = keccak256(encode('address,address,uint24,int24,address',[key.currency0,key.currency1,key.fee,key.tickSpacing,key.hooks]));
  await e.call(manager,'set',[key,1n<<96n,10n**24n]);
  const rows = [];
  for(const [protocol,address] of [[2,pair.address],[3,v3.address],[4,id]]) for(const count of [1,128]) {
    const ids = Array(count).fill(address), args = protocol === 4 ? [manager.address,ids] : [ids];
    for(const mode of ['Depths','Snapshots']) {
      const result = await e.raw({to:e.candidate.address,data:encodeFunctionData({abi:e.candidate.abi,functionName:`readV${protocol}${mode}`,args})});
      const gas = result.execResult.executionGasUsed;
      assert.ok(gas < 12_000_000n);
      rows.push({protocol,count,mode,gas:gas.toString(),returnBytes:result.execResult.returnValue.length});
    }
  }
  await fs.mkdir('.tmp',{recursive:true});
  await fs.writeFile(process.env.SWAP_EVM_PERFORMANCE_REPORT || '.tmp/amount-routing-evm-performance.json',JSON.stringify({synthetic:true,description:'Mock pools, repeated addresses; execution gas only, no RPC latency.',rows},null,2));
});

test('Hook metadata never blocks shared-Hook segments, mixed adapters or middle fees in EI/EO', async () => {
  for (const kind of ['shared', 'middle-fee', 'mixed']) for (const eo of [false, true]) {
    const e = await setup();const hooked = await e.deploy('MockHookAdapter', [e.main.address]);const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);
    const exempt = kind === 'shared';const tokens = exempt ? [e.usd, e.a, e.weth] : [e.a, e.usd, e.b];
    const first = kind === 'mixed' ? segment(e.adapter.address, [tokens[0].address, tokens[1].address], [await e.pool(tokens[0], tokens[1])])
      : segment(hooked.address, [tokens[0].address, tokens[1].address], [{ address: tokens[0].address }]);
    const second = segment(hooked.address, [tokens[1].address, tokens[2].address], [{ address: tokens[2].address }]);
    const plan = { segments: [step(first, 0n), step(second, 0n)], feeNode: exempt ? MAX : 1n };
    await e.fund(tokens[0]);
    const amount = 10n ** 16n, q = await e.call(fixed, eo ? 'requoteFixedExactOutput' : 'requoteFixedExactInput', [plan, amount, quoteContext]);
    const result = await e.call(e.main, eo ? 'swapExactOutput' : 'swapExactInput', [{ tokenIn: tokens[0].address, tokenOut: tokens[2].address, recipient: OTHER,
      amount, limit: eo ? q.amountIn : q.amountOut, plan: q.plan }]);
    assert.equal(result.amountOutReceived, q.amountOut);assert.equal(result.amountInSpent, q.amountIn);assert.equal(result.feeReceived, q.feeAmount);
  }
});

test('V3 taxed intermediate uses actual payments for EI and direct recursive pool delivery for EO', async () => {
  for (const eo of [false, true]) {
    const e = await setup();const factory = await e.deploy('MockV3Factory'), quoter = await e.deploy('MockV3Quoter');
    const v3 = await e.deploy('UniswapV3Adapter', [e.main.address, factory.address, quoter.address]);
    const pools = [];
    for (const [a, b] of [[e.usd, e.a], [e.a, e.weth]]) {
      const address = await e.call(factory, 'createPool', [a.address, b.address, 3000]);pools.push(address);
      await e.call(a, 'mint', [address, 10n ** 24n]);await e.call(b, 'mint', [address, 10n ** 24n]);
    }
    await e.call(e.a, 'setTax', [500]);await e.call(e.a, 'mint', [v3.address, 99n]);await e.fund(e.usd);
    const s = { adapter: v3.address, params: { tokens: [e.usd.address, e.a.address, e.weth.address],
      hopData: pools.map((p) => encode('(address pool,uint24 fee)', [{ pool: p, fee: 3000 }])), recipient: OTHER,
      context: encode('(uint16 fundingBps,uint16[] outputBps,uint16[] paymentBps)', [{ fundingBps: 0, outputBps: [500, 0], paymentBps: eo ? [0, 0] : [0, 500] }]) } };
    const amount = 10n ** 16n, q = await e.call(v3, eo ? 'quoteExactOutput' : 'quoteExactInput', [s.params, amount]);
    const result = await e.call(e.main, eo ? 'swapExactOutput' : 'swapExactInput', [request(e.usd.address, e.weth.address, amount, eo ? q.amountInSpent * 2n : q.amountOutReceived,
      [step(s, q.amountInSpent, eo ? amount : q.amountOutReceived)])]);
    assert.equal(result.amountOutReceived, q.amountOutReceived);assert.equal(result.amountInSpent, q.amountInSpent);
    assert.equal(await e.call(e.a, 'balanceOf', [v3.address]), 99n);
  }
});

test('native EO refunds unused ETH and conversion fees use actual trade funding', async () => {
  const e = await setup();const p = await e.pool(e.weth, e.a);const fixed = await e.deploy('FixedRouteQuoter', [e.main.address]);
  const conversion = { adapter: ZERO, params: { tokens: [ZERO, e.weth.address], hopData: ['0x'], recipient: e.main.address, context: '0x' } };
  const plan = { segments: [step(conversion, 0n), step(segment(e.adapter.address, [e.weth.address, e.a.address], [p]), 0n)], feeNode: 0n };
  const amount = 10n ** 16n, q = await e.call(fixed, 'requoteFixedExactOutput', [plan, amount, quoteContext]), limit = q.amountIn * 2n;
  const result = await e.call(e.main, 'swapExactOutput', [{ tokenIn: ZERO, tokenOut: e.a.address, recipient: OTHER, amount, limit, plan: q.plan }], { value: limit });
  assert.equal(result.inputDebited, limit);assert.equal(result.inputRefundReceived, limit - q.amountIn);
  assert.equal(result.amountInSpent, q.amountIn);assert.equal(result.feeReceived, q.feeAmount);
});

test('candidate depth removes empty V2 connectors before recomputing connectivity', async () => {
  const e = await setup(); const live = await e.pool(e.a,e.b);
  const empty = await e.call(e.factory,'createPair',[e.b.address,e.usd.address]);
  await e.call(e.b,'mint',[empty,10n**20n]); await e.call(e.at('MockPair',empty),'sync');
  const found = await e.call(e.candidate,'findCandidates',[{tokenIn:e.a.address,tokenOut:e.usd.address,
    intermediates:[e.b.address],maxHops:4n,wrappedNative:ZERO,v2Sources:[{factory:e.factory.address}],v3Sources:[],v4Sources:[]}]);
  assert.equal(found.hasRoute,false);assert.equal(found.liquidityFiltered,true);assert.equal(found.discoveryComplete,true);
  assert.equal(found.pools.length,0);assert.equal(found.depths.length,0);assert.equal(found.depthStates.length,0);
  assert.ok(live.address);
});

test('depth read failure is retained as unknown with its raw diagnostic', async () => {
  const e=await setup();const state=await e.deploy('MockV4State');
  const [currency0,currency1]=[e.a.address,e.b.address].sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase()));
  const template={fee:500,tickSpacing:10,hooks:ZERO};await e.call(state,'set',[{currency0,currency1,...template},1n]);
  await e.call(state,'setBrokenDepth',[true]);
  const found=await e.call(e.candidate,'findCandidates',[{tokenIn:e.a.address,tokenOut:e.b.address,intermediates:[],maxHops:1n,
    wrappedNative:ZERO,v2Sources:[],v3Sources:[],v4Sources:[{manager:state.address,stateView:state.address,templates:[template]}]}]);
  assert.equal(found.hasRoute,true);assert.equal(found.discoveryComplete,false);assert.deepEqual(found.depthStates,[3]);
  assert.equal(found.failures.length,1);assert.notEqual(found.failures[0].reason,'0x');
});

test('PathQuoter quotes and executes EI/EO without discovering a fee conversion', async () => {
  const e=await setup();await e.pool(e.a,e.b);await e.fund(e.a);
  const request={tokenIn:e.a.address,tokenOut:e.b.address,intermediates:[],maxHops:1n,wrappedNative:ZERO,
    v2Sources:[{factory:e.factory.address}],v3Sources:[],v4Sources:[]};
  const candidates=await e.call(e.candidate,'findCandidates',[request]);assert.equal(candidates.pools.length,1);
  const fixed=await e.deploy('FixedRouteQuoter',[e.main.address]);const path=await e.deploy('PathQuoter',[e.main.address,fixed.address]);
  const binding={adapter:e.adapter.address,forwardHookData:'0x',reverseHookData:'0x',forwardContext:'0x',reverseContext:'0x'};
  const r={candidates,bindings:[binding],amount:10n**16n,context:quoteContext};
  for(const eo of [false,true]){
    const q=await e.call(path,eo?'quoteBestExactOutput':'quoteBestExactInput',[r]);assert.equal(q.status,0);assert.equal(q.quote.feeAmount,0n);assert.equal(q.quote.plan.feeNode,MAX);
    const result=await e.call(e.main,eo?'swapExactOutput':'swapExactInput',[{tokenIn:e.a.address,tokenOut:e.b.address,recipient:OTHER,amount:r.amount,
      limit:eo?q.quote.amountIn:q.quote.amountOut,plan:q.quote.plan}]);
    assert.equal(result.feeReceived,0n);assert.equal(result.amountOutReceived,q.quote.amountOut);
  }
});

test('two swaps in one transaction clear transient session state and preserve old balances', async () => {
  const e=await setup();const pair=await e.pool(e.usd,e.weth);const invoker=await e.deploy('MockRepeatedSwaps');
  const amount=10n**16n;await e.call(e.usd,'mint',[invoker.address,amount*2n]);await e.call(e.usd,'mint',[e.main.address,77n]);
  const req=request(e.usd.address,e.weth.address,amount,1n,[step(segment(e.adapter.address,[e.usd.address,e.weth.address],[pair]),amount)]);
  await e.call(invoker,'run',[e.main.address,req]);
  assert.equal(await e.call(e.usd,'balanceOf',[invoker.address]),0n);assert.equal(await e.call(e.usd,'balanceOf',[e.main.address]),77n);
  assert.ok(await e.call(e.weth,'balanceOf',[OTHER])>0n);
});


test('batch EI/EO visits complete routes once, keeps fixed boundaries and matches the full-search winner', async () => {
  const e=await setup();const mid=await e.deploy('MockToken',[0]);
  for(const [a,b] of [[e.usd,e.a],[e.usd,e.b],[e.b,e.a],[e.usd,mid],[mid,e.a],[e.b,mid]])await e.pool(a,b);
  const fixed=await e.deploy('FixedRouteQuoter',[e.main.address]);const path=await e.deploy('PathQuoter',[e.main.address,fixed.address]);
  const candidates=await e.call(e.candidate,'findCandidates',[{tokenIn:e.usd.address,tokenOut:e.a.address,intermediates:[e.b.address,mid.address],maxHops:4n,wrappedNative:ZERO,
    v2Sources:[{factory:e.factory.address}],v3Sources:[],v4Sources:[]}]);
  const r={candidates,bindings:candidates.pools.map(()=>({adapter:e.adapter.address,forwardHookData:'0x',reverseHookData:'0x',forwardContext:'0x',reverseContext:'0x'})),amount:10n**16n,context:quoteContext};
  for(const eo of [false,true])for(const boundary of [false,true]){
    const pool=candidates.pools.find(p=>[p.key.currency0.toLowerCase(),p.key.currency1.toLowerCase()].includes(e.b.address.toLowerCase())&&[p.key.currency0.toLowerCase(),p.key.currency1.toLowerCase()].includes(e.a.address.toLowerCase()));
    const req=boundary?{...r,candidates:{...candidates,last:{enabled:true,internalMarket:false,tokenIn:e.b.address,tokenOut:e.a.address,pool,adapter:ZERO,data:'0x'}}}:r;
    const fn=eo?'quoteBestExactOutput':'quoteBestExactInput';const full=await e.call(path,fn,[req]);
    let cursor='0x',best,done=false;const seen=new Set();let count=0;
    while(!done){
      assert.ok(count++<20,'cursor must make progress');const q=await e.call(path,fn+'Batch',[req,cursor,1n,2_000_000n]);
      assert.equal(q.retryRequired,false);assert.ok(q.evaluated<=1n);done=q.done;cursor=q.cursor;
      assert.equal(q.result.evaluationComplete,done);
      if(q.result.status===0){
        const id=JSON.stringify(q.result.quote.plan,(_,v)=>typeof v==='bigint'?String(v):v);assert.ok(!seen.has(id));seen.add(id);
        if(!best||(eo?q.result.quote.amountIn<best.amountIn:q.result.quote.amountOut>best.amountOut))best=q.result.quote;
      }
    }
    assert.ok(seen.size>0);assert.equal(best.amountIn,full.quote.amountIn);assert.equal(best.amountOut,full.quote.amountOut);
    assert.deepEqual((await e.call(path,fn+'Batch',[req,cursor,1n,2_000_000n])).evaluated,0n);
  }
});

test('batch budget interruption preserves a pending route and binds the continuation to the exact request',async()=>{
  const e=await setup();await e.pool(e.usd,e.a);
  const fixed=await e.deploy('FixedRouteQuoter',[e.main.address]);const path=await e.deploy('PathQuoter',[e.main.address,fixed.address]);
  const candidates=await e.call(e.candidate,'findCandidates',[{tokenIn:e.usd.address,tokenOut:e.a.address,intermediates:[],maxHops:1n,wrappedNative:ZERO,
    v2Sources:[{factory:e.factory.address}],v3Sources:[],v4Sources:[]}]);
  const r={candidates,bindings:[{adapter:e.adapter.address,forwardHookData:'0x',reverseHookData:'0x',forwardContext:'0x',reverseContext:'0x'}],amount:10n**16n,context:quoteContext};
  const fn='quoteBestExactInputBatch';
  const low=await e.call(path,fn,[r,'0x',2n,1_000n]);assert.equal(low.retryRequired,true);assert.equal(low.evaluated,0n);assert.equal(low.done,false);
  const resumed=await e.call(path,fn,[r,low.cursor,2n,2_000_000n]);assert.equal(resumed.done,true);assert.equal(resumed.evaluated,1n);assert.equal(resumed.result.status,0);
  const full=await e.call(path,'quoteBestExactInput',[r]);assert.deepEqual(resumed.result.quote,full.quote);
  await rejectsError(()=>e.call(path,fn,[{...r,amount:r.amount+1n},low.cursor,2n,2_000_000n]),path,'SearchSessionChanged');
  await rejectsError(()=>e.call(path,'quoteBestExactOutputBatch',[r,low.cursor,2n,2_000_000n]),path,'SearchSessionChanged');
  // Stop before evaluating, leaving enough gas to encode the cursor/result.
  const yielded=await e.call(path,fn,[r,'0x',2n,2_000_000n],{gasLimit:3_000_000n});assert.equal(yielded.evaluated,0n);assert.equal(yielded.done,false);
  assert.equal((await e.call(path,fn,[r,yielded.cursor,2n,2_000_000n])).result.status,0);
  const bomb=await e.deploy('MockLargeRevertAdapter');
  const bounded=await e.call(path,fn,[{...r,bindings:[{...r.bindings[0],adapter:bomb.address}]},'0x',2n,2_000_000n]);
  assert.equal(bounded.retryRequired,true);assert.equal(bounded.done,false);assert.equal(bounded.evaluated,0n);
  const cfg=await e.call(e.main,'getFeeConfig');await e.call(e.main,'setFeeConfig',[{...cfg,bps:81n}]);
  await rejectsError(()=>e.call(path,fn,[r,low.cursor,2n,2_000_000n]),path,'SearchSessionChanged');
});

test('batch search compares fee-free direct routes with routes charging a middle currency',async()=>{
  const e=await setup();await e.pool(e.a,e.b);await e.pool(e.a,e.usd);await e.pool(e.b,e.usd);
  const fixed=await e.deploy('FixedRouteQuoter',[e.main.address]);const path=await e.deploy('PathQuoter',[e.main.address,fixed.address]);
  const candidates=await e.call(e.candidate,'findCandidates',[{tokenIn:e.a.address,tokenOut:e.b.address,intermediates:[e.usd.address],maxHops:2n,wrappedNative:ZERO,v2Sources:[{factory:e.factory.address}],v3Sources:[],v4Sources:[]}]);
  const binding={adapter:e.adapter.address,forwardHookData:'0x',reverseHookData:'0x',forwardContext:'0x',reverseContext:'0x'};
  const r={candidates,bindings:candidates.pools.map(()=>binding),amount:10n**16n,context:quoteContext};
  for(const eo of [false,true]){
    const fn=eo?'quoteBestExactOutput':'quoteBestExactInput';const full=await e.call(path,fn,[r]);let cursor='0x',done=false,best,count=0;const fees=new Set();
    while(!done){
      assert.ok(count++<10);const q=await e.call(path,fn+'Batch',[r,cursor,1n,3_000_000n]);cursor=q.cursor;done=q.done;
      assert.equal(q.retryRequired,false);
      if(q.result.status===0){fees.add(q.result.quote.feeAmount>0n);if(!best||(eo?q.result.quote.amountIn<best.amountIn:q.result.quote.amountOut>best.amountOut))best=q.result.quote;}
    }
    assert.deepEqual([...fees].sort(),[false,true]);assert.equal(best.amountIn,full.quote.amountIn);assert.equal(best.amountOut,full.quote.amountOut);assert.equal(best.feeAmount,0n);
  }
});


test('supplied route batches match legacy EI/EO winners, preserve fees and isolate failures without graph traversal',async()=>{
  const e=await setup();const direct=await e.pool(e.a,e.b),first=await e.pool(e.a,e.usd),last=await e.pool(e.usd,e.b);
  const fixed=await e.deploy('FixedRouteQuoter',[e.main.address]),path=await e.deploy('PathQuoter',[e.main.address,fixed.address]);
  const leg=(from,to,pool)=>({tokenIn:from.address,tokenOut:to.address,adapter:e.adapter.address,data:encode('address',[pool.address]),context:'0x',protocol:0});
  const routes=[[leg(e.a,e.b,direct)],[leg(e.a,e.usd,first),leg(e.usd,e.b,last)]];
  const request={tokenIn:e.a.address,tokenOut:e.b.address,maxHops:4n,routes,amount:10n**16n,context:quoteContext};
  const emptyHash='0x'+'0'.repeat(64);
  const candidates=await e.call(e.candidate,'findCandidates',[{tokenIn:e.a.address,tokenOut:e.b.address,intermediates:[e.usd.address],maxHops:4n,wrappedNative:ZERO,v2Sources:[{factory:e.factory.address}],v3Sources:[],v4Sources:[]}]);
  const legacy={candidates,bindings:candidates.pools.map(()=>({adapter:e.adapter.address,forwardHookData:'0x',reverseHookData:'0x',forwardContext:'0x',reverseContext:'0x'})),amount:request.amount,context:quoteContext};
  for(const eo of [false,true]){
    const fn=eo?'quoteRoutesExactOutput':'quoteRoutesExactInput';
    const q=await e.call(path,fn,[request,emptyHash,4_000_000n]);
    assert.equal(q.done,true);assert.equal(q.evaluated,2n);assert.equal(q.retryRequired,false);
    assert.deepEqual(q.result.quote,(await e.call(path,eo?'quoteBestExactOutput':'quoteBestExactInput',[legacy])).quote);
    const many={...request,routes:[...Array(12).fill(routes[1]),routes[0]]};
    const complete=await e.call(path,fn,[many,emptyHash,4_000_000n]);
    assert.equal(complete.done,true);assert.equal(complete.evaluated,13n);
    const partial=await e.call(path,fn,[many,emptyHash,4_000_000n],{gasLimit:6_500_000n});
    assert.ok(partial.evaluated>0n&&partial.evaluated<13n);assert.equal(partial.done,false);
    const rest=await e.call(path,fn,[{...many,routes:many.routes.slice(Number(partial.evaluated))},partial.feeConfigHash,4_000_000n]);
    assert.equal(rest.done,true);assert.equal(partial.evaluated+rest.evaluated,13n);
    assert.deepEqual(rest.result.quote,complete.result.quote);
    const middle=await e.call(path,fn,[{...request,routes:[routes[1]]},q.feeConfigHash,4_000_000n]);
    assert.ok(middle.result.quote.feeAmount>0n);
    assert.deepEqual(middle.result.quote,await e.call(fixed,'quotePath',[routes[1],1n,eo,request.amount,quoteContext]));
    const low=await e.call(path,fn,[request,emptyHash,1000n]);assert.equal(low.evaluated,0n);assert.equal(low.done,false);assert.equal(low.retryRequired,true);
    const failed=[{...routes[0][0],data:encode('address',[first.address])}];
    const recovered=await e.call(path,fn,[{...request,routes:[failed,...routes]},emptyHash,4_000_000n]);
    assert.equal(recovered.evaluated,3n);assert.equal(recovered.result.failures.length,1);assert.deepEqual(recovered.result.quote,q.result.quote);
    for(const bad of [[],[{...routes[0][0],tokenIn:ZERO}], [routes[1][0],routes[0][0]], [{...routes[0][0],adapter:ZERO}], [...routes[1],leg(e.b,e.a,direct),routes[0][0]]]){
      await rejectsError(()=>e.call(path,fn,[{...request,routes:[bad]},emptyHash,4_000_000n]),path,'InvalidAdapterData');
    }
    await rejectsError(()=>e.call(path,fn,[{...request,routes:[routes[1]],maxHops:1n},emptyHash,4_000_000n]),path,'InvalidAdapterData');
    const cfg=await e.call(e.main,'getFeeConfig');await e.call(e.main,'setFeeConfig',[{...cfg,bps:cfg.bps+1n}]);
    await rejectsError(()=>e.call(path,fn,[request,q.feeConfigHash,4_000_000n]),path,'SearchSessionChanged');
  }
});

test('raw-unit fee floors agree in EI/EO at input, middle and output; zero is not collected',async()=>{
  for(const eo of [false,true])for(const position of [0,1,2]){
    const e=await setup();const adapter=await e.deploy('MockCallbackAdapter',[e.main.address]);const fixed=await e.deploy('FixedRouteQuoter',[e.main.address]);
    const coins=position===0?[e.usd,e.a,e.b]:position===1?[e.a,e.usd,e.b]:[e.a,e.b,e.usd];await e.fund(coins[0]);await e.call(e.usd,'setRejectZeroTransfer',[true]);
    const plan={segments:[step(segment(adapter.address,[coins[0].address,coins[1].address],[coins[0]]),0n),step(segment(adapter.address,[coins[1].address,coins[2].address],[coins[1]]),0n)],feeNode:BigInt(position)};
    const cfg=await e.call(e.main,'getFeeConfig');
    for(const amount of [1n,124n,125n,126n,1000000n,10n**18n]){
      const before=await e.call(e.usd,'balanceOf',[cfg.recipient]);
      const q=await e.call(fixed,eo?'requoteFixedExactOutput':'requoteFixedExactInput',[plan,amount,quoteContext]);
      assert.equal(q.feeAmount,q.amountIn*80n/10000n);assert.equal(q.amountOut,q.amountIn-q.feeAmount);
      const result=await e.call(e.main,eo?'swapExactOutput':'swapExactInput',[{tokenIn:coins[0].address,tokenOut:coins[2].address,recipient:OTHER,amount,limit:eo?q.amountIn:q.amountOut,plan:q.plan}]);
      assert.equal(result.feeReceived,q.feeAmount);assert.equal(result.amountInSpent,q.amountIn);assert.equal(result.amountOutReceived,q.amountOut);
      assert.equal(await e.call(e.usd,'balanceOf',[cfg.recipient]),before+q.feeAmount);
    }
    await rejectsError(()=>e.call(fixed,'requoteFixedExactInput',[{...plan,feeNode:MAX},1000n,quoteContext]),fixed,'InvalidFeePlan');
    await rejectsError(()=>e.call(e.main,'swapExactInput',[{tokenIn:coins[0].address,tokenOut:coins[2].address,recipient:OTHER,amount:1000n,limit:1n,plan:{...plan,feeNode:MAX}}]),e.main,'InvalidFeePlan');
  }
});

test('fee math retains full raw precision near uint256 limits and configurable token lists can be empty',async()=>{
  const e=await setup();const math=await e.deploy('MathHarness');
  for(const amount of [0n,1n,124n,125n,199n,1000000n,10n**18n,MAX])for(const bps of [0n,1n,80n,9999n])assert.equal(await e.call(math,'fee',[amount,bps]),amount*bps/10000n);
  const cfg=await e.call(e.main,'getFeeConfig');
  await rejectsError(()=>e.call(e.main,'setFeeConfig',[{...cfg,tokens:[e.usd.address,e.usd.address]}]),e.main,'InvalidFeePlan');
  await rejectsError(()=>e.call(e.main,'setFeeConfig',[{...cfg,tokens:[]}],{from:OTHER}),e.main,'UnauthorizedCaller');
  await e.call(e.main,'setFeeConfig',[{...cfg,tokens:[]}]);
  const pair=await e.pool(e.usd,e.a);await e.fund(e.usd);
  const fixed=await e.deploy('FixedRouteQuoter',[e.main.address]);
  const req=request(e.usd.address,e.a.address,10000n,1n,[step(segment(e.adapter.address,[e.usd.address,e.a.address],[pair]),10000n)]);
  const q=await e.call(fixed,'requoteFixedExactInput',[req.plan,req.amount,quoteContext]);assert.equal(q.feeAmount,0n);
  const result=await e.call(e.main,'swapExactInput',[{...req,plan:q.plan}]);assert.equal(result.feeReceived,0n);assert.equal(result.amountOutReceived,q.amountOut);
});
