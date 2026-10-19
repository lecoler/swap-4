import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import solc from 'solc';
import { encodeAbiParameters, decodeAbiParameters, parseAbiParameters, decodeErrorResult } from 'viem';
import { localVM, OTHER } from '../../robinhood/test/vm.mjs';

const mock = `// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {SwapTypes as T} from "robinhood/SwapTypes.sol";
import {LayeredPathQuoter} from "LayeredPathQuoter.sol";
import {FixedRouteQuoter} from "robinhood/FixedRouteQuoter.sol";
contract RejectWinnerQuoter {
    FixedRouteQuoter public inner;
    constructor(address target){inner=FixedRouteQuoter(target);}
    function quotePath(T.QuoteLeg[] calldata path,uint256 fee,bool eo,uint256 amount,T.QuoteContext calldata context) external returns(T.RouteQuote memory){
        require(abi.decode(path[0].data,(uint256))!=200,"REJECT_WINNER");
        return inner.quotePath(path,fee,eo,amount,context);
    }
}
contract BoundInspector is LayeredPathQuoter {
    function lower(T.QuoteLeg calldata leg,uint256 amount) external view returns(uint256){return _optimisticInput(leg,amount);}
}
contract BoundPool {
    uint160 public slot0;
    uint256 public rate;
    constructor(uint160 price,uint256 rate_){slot0=price;rate=rate_;}
    function setPrice(uint160 price) external {slot0=price;}
    function getSlot0(bytes32) external view returns(uint160){return slot0;}
}
contract ReservePool {
    uint256 private a;uint256 private b;
    function set(uint256 x,uint256 y) external {a=x;b=y;}
    function getReserves() external view returns(uint256,uint256,uint256){return(a,b,0);}
}
contract FeeOnlyMock {function config() external pure returns(uint256){return 1;}}
contract EmptyQuoteAdapter {
    function quoteExactOutput(T.SegmentParams calldata,uint256) external pure returns(T.SegmentAmounts memory){assembly("memory-safe"){revert(0,0)}}
}
contract KnownFeeLayered is LayeredPathQuoter {
    function _feeOnlyHook(address hook) internal view override returns(bool){return hook.codehash==keccak256(type(FeeOnlyMock).runtimeCode);}
}
contract BoundAdapter {
    struct InfinityKey {address currency0;address currency1;address hooks;address poolManager;uint24 fee;bytes32 parameters;}
    struct InfinityHop {InfinityKey key;bytes hookData;}
    function poolManager() external view returns(address){return address(this);}
    function extsload(bytes32) external pure returns(bytes32){return bytes32(uint256(1)<<95);}
    function getQuoteScope(T.SegmentParams calldata s) external pure returns(bytes32[] memory ids,address[] memory hooks){
        ids=new bytes32[](s.hopData.length);hooks=new address[](ids.length);
        for(uint256 i;i<ids.length;++i){ids[i]=keccak256(s.hopData[i]);if(s.hopData[i].length!=64)hooks[i]=s.hopData[i].length>=288?abi.decode(s.hopData[i],(InfinityHop)).key.hooks:abi.decode(s.hopData[i],(T.V4Hop)).key.hooks;}
    }
    function quoteExactOutput(T.SegmentParams calldata s,uint256 amount) external view returns(T.SegmentAmounts memory q){
        // Models an adapter needing more than the old 4m first attempt. No burn loop.
        if(gasleft()<8_000_000)assembly("memory-safe"){revert(0,0)}
        q.amountOutReceived=amount;
        for(uint256 i=s.hopData.length;i>0;){bytes memory hop=s.hopData[--i];
            uint256 rate=hop.length==64?BoundPool(abi.decode(hop,(T.V3Hop)).pool).rate():hop.length>=288?BoundPool(abi.decode(hop,(InfinityHop)).key.poolManager).rate():abi.decode(hop,(T.V4Hop)).key.fee;
            require(rate!=0,"TERMINAL_FAIL");
            amount=(amount*rate+99)/100;
        }
        q.amountInSpent=amount;
    }
}
contract LayeredMock {
    uint256 public calls;
    function wrappedNative() external pure returns(address){return address(102);}
    function getFeeConfig() external pure returns(T.FeeConfig memory c){
        c.recipient=address(999);c.bps=80;c.tokens=new address[](1);c.tokens[0]=address(102);
    }
    function getQuoteScope(T.SegmentParams calldata s) external view returns(bytes32[] memory ids,address[] memory hooks){
        ids=new bytes32[](s.hopData.length);hooks=new address[](s.hopData.length);
        for(uint256 i;i<ids.length;++i)ids[i]=keccak256(abi.encode(address(this),s.tokens[i],s.tokens[i+1],s.hopData[i]));
    }
    function quoteExactInput(T.SegmentParams calldata s,uint256 amount) external returns(T.SegmentAmounts memory q){
        ++calls;q.amountInSpent=amount;
        for(uint256 i;i<s.hopData.length;++i)amount=amount*abi.decode(s.hopData[i],(uint256))/100;
        q.amountOutReceived=amount;
    }
    function quoteExactOutput(T.SegmentParams calldata s,uint256 amount) external returns(T.SegmentAmounts memory q){
        ++calls;q.amountOutReceived=amount;
        for(uint256 i=s.hopData.length;i!=0;){uint256 p=abi.decode(s.hopData[--i],(uint256));amount=(amount*100+p-1)/p;}
        q.amountInSpent=amount;
    }
}`;
const built = (async () => {
  const sources = { 'LayeredMock.sol': { content: mock } };
  for (const file of ['SwapTypes.sol', 'SwapMath.sol', 'SwapErrors.sol', 'FixedRouteQuoter.sol']) sources['robinhood/' + file] = {
    content: await fs.readFile('ca/swap/robinhood/' + file, 'utf8') };
  sources['LayeredPathQuoter.sol'] = { content: (await fs.readFile('ca/swap/robinhood/LayeredPathQuoter.sol', 'utf8')).replaceAll('"./', '"robinhood/') };
  const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings: {
    optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: 'cancun',
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } } })));
  assert.deepEqual(out.errors?.filter(e => e.severity === 'error') ?? [], []);
  return Object.fromEntries(Object.values(out.contracts).flatMap(cs => Object.entries(cs).map(([n, c]) => [n,
    { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object }])));
})();
const coin = n => '0x' + n.toString(16).padStart(40, '0');
async function setup() {
  const e = await localVM(await built, { chainId: 56 });
  const adapter = await e.deploy('LayeredMock'), fixed = await e.deploy('FixedRouteQuoter', [adapter.address]);
  const layered = await e.deploy('LayeredPathQuoter');
  const leg = (a, b, rate) => ({ tokenIn: coin(a), tokenOut: coin(b), adapter: adapter.address, protocol: 0,
    data: encodeAbiParameters(parseAbiParameters('uint256'), [BigInt(rate)]), context: '0x' });
  const group = { currencies: [coin(101), coin(102), coin(103)], roots: [0, 1], nodes: [
    { leg: 0, next: [2, 3] }, { leg: 1, next: [2, 3] }, { leg: 2, next: [] }, { leg: 3, next: [] }] };
  const request = { tokenIn: coin(101), tokenOut: coin(103), maxHops: 2n, amount: 100000n,
    legs: [leg(101, 102, 100), leg(101, 102, 200), leg(102, 103, 300), leg(102, 103, 400), leg(101, 103, 700)],
    groups: [group, structuredClone(group), { currencies: [coin(101), coin(103)], roots: [0], nodes: [{ leg: 4, next: [] }] }],
    context: { recipient: OTHER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 } };
  return { ...e, adapter, fixed, layered, request, quote: (r, eo) => e.call(layered, 'quote', [r, fixed.address, adapter.address, 4000000n,eo,0n,'0x']) };
}

test('layered EI selects the final winner, charges the middle currency once and isolates probe state', async () => {
  const e = await setup(), r = await e.quote(e.request, false);
  assert.equal(r.status, 0);assert.equal(r.evaluationComplete, true);
  assert.equal(r.quote.amountOut, 793600n);assert.equal(r.quote.amountIn, 100000n);
  assert.equal(r.quote.feeAmount, 1600n);assert.equal(r.quote.feeToken.toLowerCase(), coin(102));
  assert.equal(r.winningGroup, 0n);assert.deepEqual(r.groups[0].path, [1n, 3n]);
  assert.equal(r.fullChecks, 3n);assert.equal(r.probes, 4n);assert.equal(r.cacheHits, 4n);
  assert.equal(await e.call(e.adapter, 'calls'), 0n);
});

test('layered EO walks the reverse trie and matches complete-route gross rounding', async () => {
  const e = await setup(), ei = await e.quote(e.request, false);
  e.request.amount = ei.quote.amountOut;
  const reverse = { currencies: [coin(101), coin(102), coin(103)], roots: [0, 1], nodes: [
    { leg: 2, next: [2, 3] }, { leg: 3, next: [2, 3] }, { leg: 0, next: [] }, { leg: 1, next: [] }] };
  e.request.groups[0] = reverse;e.request.groups[1] = structuredClone(reverse);
  const eo = await e.quote(e.request, true);
  assert.equal(eo.evaluationComplete, true);assert.equal(eo.quote.amountIn, 100000n);
  // 199999 - floor(199999 * 80 / 10000) = 198400; EO needs one less
  // intermediate unit than EI produced, while the original input still rounds to 100000.
  assert.equal(eo.quote.amountOut, 793600n);assert.equal(eo.quote.feeAmount, 1599n);
  assert.equal(eo.quote.plan.segments[0].amountOut, 199999n);assert.equal(eo.cacheHits, 4n);
  assert.equal(await e.call(e.adapter, 'calls'), 0n);
  const whole = await e.call(e.fixed, 'quotePath', [[e.request.legs[1], e.request.legs[3]], 1n, true, e.request.amount, e.request.context]);
  assert.deepEqual(eo.quote, whole);
});

test('layered rejects invalid loss rates and cyclic combination input', async () => {
  const e = await setup();
  const invalid = error => { assert.equal(decodeErrorResult({ abi: e.layered.abi, data: error.data }).errorName, 'InvalidRequest');return true; };
  const loss = structuredClone(e.request);loss.context.finalTransferBps = 10000;
  await assert.rejects(() => e.quote(loss, false), invalid);
  const cycle = structuredClone(e.request);cycle.groups[0].nodes[0].next = [0];
  await assert.rejects(() => e.quote(cycle, false), invalid);
  const empty = { ...e.request, groups: [] };
  const result = await e.quote(empty, false);assert.equal(result.status, 1);assert.equal(result.evaluationComplete, true);
});

test('different continuation sets are compared instead of discarding a weaker first leg', async () => {
  const e = await setup();
  const r = structuredClone(e.request);
  r.legs[2].data = encodeAbiParameters(parseAbiParameters('uint256'), [900n]);
  r.groups = [{ currencies: [coin(101), coin(102), coin(103)], roots: [0, 1], nodes: [
    {leg:0,next:[2]}, {leg:1,next:[3]}, {leg:2,next:[]}, {leg:3,next:[]} ] }];
  const ei = await e.quote(r,false);
  assert.equal(ei.quote.amountOut, 892800n);assert.deepEqual(ei.groups[0].path,[0n,2n]);
  assert.equal(ei.fullChecks,1n);
  r.amount=892800n;
  r.groups[0].nodes=[{leg:2,next:[2]},{leg:3,next:[3]},{leg:0,next:[]},{leg:1,next:[]}];
  const eo=await e.quote(r,true);
  assert.equal(eo.quote.amountIn,99999n);assert.deepEqual(eo.groups[0].path,[0n,2n]);
});

test('final delivery and fee transfer loss contexts match FixedRouteQuoter in both directions',async()=>{
  const e=await setup();
  for(const outputFee of [false,true])for(const eo of [false,true]){
    const r=structuredClone(e.request);
    r.tokenIn=coin(outputFee?101:102);r.tokenOut=coin(outputFee?102:103);
    r.legs=[{...r.legs[0],tokenIn:r.tokenIn,tokenOut:r.tokenOut},
      {...r.legs[1],tokenIn:r.tokenIn,tokenOut:r.tokenOut}];
    r.groups=[{currencies:[r.tokenIn,r.tokenOut],roots:[0,1],nodes:[{leg:0,next:[]},{leg:1,next:[]}]}];
    r.context={recipient:OTHER,finalTransferBps:outputFee?100:0,feeCollectionBps:outputFee?0:200,feePayoutBps:300};
    const result=await e.quote(r,eo);
    const whole=await e.call(e.fixed,'quotePath',[[r.legs[1]],outputFee?1n:0n,eo,r.amount,r.context]);
    assert.equal(result.evaluationComplete,true);assert.deepEqual(result.quote,whole);
  }
});

test('gas cursor resumes at the first unfinished group without repeating completed groups',async()=>{
  const e=await setup();
  const low=await e.call(e.layered,'quote',[e.request,e.fixed.address,e.adapter.address,4000000n,false,0n,'0x'],{gasLimit:800000n});
  assert.equal(low.evaluationComplete,false);assert.equal(low.nextGroup,0n);assert.equal(low.status,3);
  const resumed=await e.call(e.layered,'quote',[e.request,e.fixed.address,e.adapter.address,4000000n,false,1n,low.memo]);
  assert.equal(resumed.evaluationComplete,true);assert.equal(resumed.nextGroup,3n);
  assert.equal(resumed.fullChecks,2n);assert.equal(resumed.groups[0].valid,false);assert.equal(resumed.quote.amountOut,793600n);
});

test('continuation memo reuses completed probes and rejects another block',async()=>{
  const e=await setup(),r={...e.request,groups:Array.from({length:20},()=>structuredClone(e.request.groups[0]))};
  const args=[r,e.fixed.address,e.adapter.address,4000000n,false];
  const low=await e.call(e.layered,'quote',[...args,0n,'0x'],{gasLimit:1600000n});
  assert.equal(low.evaluationComplete,false);assert.ok(low.probes>0n);assert.notEqual(low.memo,'0x');
  const resumed=await e.call(e.layered,'quote',[...args,low.nextGroup,low.memo]);
  assert.equal(resumed.evaluationComplete,true);assert.equal(resumed.probes,0n);assert.ok(resumed.cacheHits>0n);
  assert.equal(resumed.quote.amountOut,793600n);
  const shape=parseAbiParameters('uint256,bytes32[],uint256[],bool[]');
  const values=decodeAbiParameters(shape,low.memo);
  const stale=encodeAbiParameters(shape,[values[0]+1n,...values.slice(1)]);
  await assert.rejects(()=>e.call(e.layered,'quote',[...args,low.nextGroup,stale]),error=>{
    assert.equal(decodeErrorResult({abi:e.layered.abi,data:error.data}).errorName,'InvalidRequest');return true;
  });
  const changed=await e.call(e.layered,'quote',[{...r,amount:200000n},...args.slice(1),low.nextGroup,low.memo]);
  assert.ok(changed.probes>0n);assert.equal(changed.quote.amountOut,1587200n);
});

test('cached amount lookups keep distinct pools and amounts through hash collisions and growth',async()=>{
  const e=await setup(),base=e.request.legs[0];
  const legs=Array.from({length:65},(_,i)=>({...base,tokenOut:coin(103),data:encodeAbiParameters(parseAbiParameters('uint256'),[BigInt(100+i)])}));
  const g={currencies:[coin(101),coin(103)],roots:legs.map((_,i)=>i),nodes:legs.map((_,i)=>({leg:i,next:[]}))};
  const q=await e.quote({...e.request,legs,groups:[g,structuredClone(g)]},false);
  assert.equal(q.quote.amountOut,164000n);assert.equal(q.probes,65n);assert.equal(q.cacheHits,65n);
});

test('failed full verification tries the remaining branch using the existing probe cache',async()=>{
  const e=await setup(),reject=await e.deploy('RejectWinnerQuoter',[e.fixed.address]);
  for(const eo of [false,true]){
    const r=structuredClone(e.request);r.groups=r.groups.slice(0,1);
    if(eo)r.groups[0].nodes=[{leg:2,next:[2,3]},{leg:3,next:[2,3]},{leg:0,next:[]},{leg:1,next:[]}];
    const q=await e.call(e.layered,'quote',[r,reject.address,e.adapter.address,4000000n,eo,0n,'0x']);
    assert.equal(q.evaluationComplete,true);assert.equal(q.status,0);
    assert.equal(q.groups[0].path[0],0n);assert.ok(q.cacheHits>0n);
    const whole=await e.call(e.fixed,'quotePath',[q.groups[0].path.map(i=>r.legs[Number(i)]),1n,eo,r.amount,r.context]);
    assert.deepEqual(q.quote,whole);assert.ok(q.fullChecks>1n);
  }
});

async function boundedSetup() {
  const e=await setup(), adapter=await e.deploy('BoundAdapter');
  const cheap=await e.deploy('BoundPool',[1n<<96n,100n]);
  const costly=await e.deploy('BoundPool',[1n<<95n,500n]);
  const v3=(pool,a=101,b=103)=>({tokenIn:coin(a),tokenOut:coin(b),adapter:adapter.address,protocol:1,context:'0x',
    data:encodeAbiParameters(parseAbiParameters('address,uint24'),[pool.address,0])});
  const hooked=(rate,a=101,b=103,hooks=coin(900))=>({tokenIn:coin(a),tokenOut:coin(b),adapter:adapter.address,protocol:2,context:'0x',
    data:encodeAbiParameters(parseAbiParameters('((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key,bytes hookData)'),
      [{key:{currency0:coin(a),currency1:coin(b),fee:rate,tickSpacing:1,hooks},hookData:'0x'}])});
  const r={...e.request,amount:1000n,legs:[v3(cheap),v3(costly)],groups:[{currencies:[coin(101),coin(103)],roots:[0,1],nodes:[{leg:0,next:[]},{leg:1,next:[]}]}]};
  return {...e,adapter,cheap,costly,v3,hooked,r};
}

test('singleton EO shares a failed hook-free manager suffix with later groups',async()=>{
  const e=await boundedSetup(),r={...e.r,legs:[e.hooked(0,104,103,coin(0)),e.hooked(100,104,103,coin(0)),{...e.request.legs[0],tokenOut:coin(104)}]};
  r.groups=[{currencies:[coin(101),coin(104),coin(103)],roots:[0],nodes:[{leg:0,next:[1]},{leg:2,next:[]}]},
    {currencies:[coin(101),coin(104),coin(103)],roots:[0,1],nodes:[{leg:0,next:[2]},{leg:1,next:[2]},{leg:2,next:[]}]}];
  const q=await e.quote(r,true);
  assert.equal(q.evaluationComplete,true);assert.equal(q.quote.amountIn,1000n);
  assert.equal(q.probes,3n);assert.equal(q.failures,1n);assert.equal(q.cacheHits,1n);
  assert.equal(q.fullChecks,1n);assert.equal(q.groups[0].valid,false);
  // An unknown hook retains complete-route verification, not an inferred failure.
  r.legs[0]=e.hooked(0,104,103);
  const hooked=await e.quote(r,true);
  assert.equal(hooked.fullChecks,2n);assert.equal(hooked.cacheHits,0n);
  assert.equal(hooked.quote.amountIn,q.quote.amountIn);
});

test('ordinary singleton EO keeps direct verification with no additional probes',async()=>{
  const e=await boundedSetup();
  for(const leg of [e.v3(e.cheap),e.hooked(100,101,103,coin(0))]){
    const r={...e.r,legs:[leg],groups:[{currencies:[coin(101),coin(103)],roots:[0],nodes:[{leg:0,next:[]}]}]};
    const q=await e.quote(r,true);
    assert.equal(q.evaluationComplete,true);assert.equal(q.quote.amountIn,1000n);
    assert.equal(q.probes,0n);assert.equal(q.fullChecks,1n);
  }
});

test('all-singleton EO groups probe a shared failing manager suffix only once',async()=>{
  const e=await boundedSetup(),prefix=(a,b)=>({...e.request.legs[0],tokenIn:coin(a),tokenOut:coin(b)});
  const r={...e.r,maxHops:3n,legs:[prefix(101,104),prefix(101,105),prefix(105,104),e.hooked(0,104,103,coin(0)),e.v3(e.cheap)],
    groups:[{currencies:[coin(101),coin(104),coin(103)],roots:[0],nodes:[{leg:3,next:[1]},{leg:0,next:[]}]},
      {currencies:[coin(101),coin(105),coin(104),coin(103)],roots:[0],nodes:[{leg:3,next:[1]},{leg:2,next:[2]},{leg:1,next:[]}]},
      {currencies:[coin(101),coin(103)],roots:[0],nodes:[{leg:4,next:[]}]}]};
  const q=await e.quote(r,true);
  assert.equal(q.evaluationComplete,true);assert.equal(q.winningGroup,2n);
  assert.equal(q.probes,1n);assert.equal(q.failures,1n);assert.equal(q.cacheHits,1n);assert.equal(q.fullChecks,1n);
  const single=await e.quote({...r,groups:[r.groups[2]]},true);
  assert.deepEqual(q.quote,single.quote);assert.equal(single.probes,0n);
});

test('shared EO suffix respects fee-adjusted output and still verifies successful whole routes',async()=>{
  const e=await boundedSetup(),suffix=e.hooked(100,104,102,coin(0)),prefix={...e.request.legs[0],tokenOut:coin(104)};
  const r={...e.r,tokenOut:coin(102),legs:[prefix,suffix],
    context:{recipient:OTHER,finalTransferBps:100,feeCollectionBps:0,feePayoutBps:0},
    groups:Array.from({length:2},()=>({currencies:[coin(101),coin(104),coin(102)],roots:[0],nodes:[{leg:1,next:[1]},{leg:0,next:[]}]}))};
  const q=await e.quote(r,true);
  const whole=await e.call(e.fixed,'quotePath',[[prefix,suffix],2n,true,r.amount,r.context]);
  assert.deepEqual(q.quote,whole);assert.equal(q.probes,1n);assert.equal(q.cacheHits,1n);assert.equal(q.fullChecks,2n);
  r.groups[1].nodes[0].next.push(2);r.groups[1].nodes.push({leg:0,next:[]});
  const shared=await e.quote(r,true);
  assert.deepEqual(shared.quote,whole);assert.equal(shared.probes,2n);assert.equal(shared.cacheHits,2n);assert.equal(shared.fullChecks,2n);
});

test('a hook-dependent prefix keeps singleton full verification even with a shared standard suffix',async()=>{
  const e=await boundedSetup(),legs=[e.hooked(50,101,104),e.hooked(100,104,103,coin(0))];
  const r={...e.r,legs,groups:Array.from({length:2},()=>({currencies:[coin(101),coin(104),coin(103)],roots:[0],nodes:[{leg:1,next:[1]},{leg:0,next:[]}]}))};
  r.groups[1]={currencies:[coin(101),coin(104),coin(103)],roots:[0,1],
    nodes:[{leg:1,next:[2]},{leg:1,next:[2]},{leg:0,next:[]}]};
  const q=await e.quote(r,true);
  assert.equal(q.evaluationComplete,true);assert.equal(q.probes,2n);assert.equal(q.cacheHits,1n);assert.equal(q.fullChecks,2n);
  assert.equal(q.quote.amountIn,500n);
});

test('a failed whole route does not poison a successful shared suffix',async()=>{
  const e=await boundedSetup(),reject=await e.deploy('RejectWinnerQuoter',[e.fixed.address]);
  const prefix=(a,b,rate)=>({...e.request.legs[0],tokenIn:coin(a),tokenOut:coin(b),
    data:encodeAbiParameters(parseAbiParameters('uint256'),[BigInt(rate)])});
  const r={...e.r,maxHops:3n,legs:[prefix(101,104,200),prefix(101,105,100),prefix(105,104,100),e.hooked(100,104,103,coin(0))],
    groups:[{currencies:[coin(101),coin(104),coin(103)],roots:[0],nodes:[{leg:3,next:[1]},{leg:0,next:[]}]},
      {currencies:[coin(101),coin(105),coin(104),coin(103)],roots:[0],nodes:[{leg:3,next:[1,2]},{leg:2,next:[3]},{leg:2,next:[3]},{leg:1,next:[]}]}]};
  const q=await e.call(e.layered,'quote',[r,reject.address,await e.call(e.fixed,'executor'),4000000n,true,0n,'0x']);
  assert.equal(q.evaluationComplete,true);assert.equal(q.winningGroup,1n);assert.equal(q.quote.amountIn,1000n);
  assert.equal(q.probes,3n);assert.ok(q.cacheHits>=1n);assert.equal(q.failures,0n);assert.equal(q.fullChecks,2n);
});

test('shared EO singleton does not cache a probe cut short by the outer gas allowance',async()=>{
  const e=await boundedSetup(),leg=e.hooked(100,104,103,coin(0));
  const r={...e.r,legs:[{...e.request.legs[0],tokenOut:coin(104)},leg],groups:Array.from({length:2},()=>({currencies:[coin(101),coin(104),coin(103)],roots:[0],nodes:[{leg:1,next:[1]},{leg:0,next:[]}]}))};
  r.groups[1].nodes[0].next.push(2);r.groups[1].nodes.push({leg:0,next:[]});
  const args=[r,e.fixed.address,await e.call(e.fixed,'executor'),4000000n,true,0n];
  const low=await e.call(e.layered,'quote',[...args,'0x'],{gasLimit:1600000n});
  assert.equal(low.evaluationComplete,false);assert.equal(low.probes,0n);assert.equal(low.failures,0n);
  const resumed=await e.call(e.layered,'quote',[...args,low.memo]);
  assert.equal(resumed.evaluationComplete,true);assert.equal(resumed.quote.amountIn,1000n);
  assert.equal(resumed.probes,2n);assert.equal(resumed.cacheHits,2n);
});

test('an insufficient allowance is not carried as a failed quote in the memo',async()=>{
  const e=await boundedSetup(),args=[e.r,e.fixed.address,await e.call(e.fixed,'executor'),4000000n,true,0n];
  const low=await e.call(e.layered,'quote',[...args,'0x'],{gasLimit:1600000n});
  assert.equal(low.evaluationComplete,false);assert.equal(low.probes,0n);
  const [,keys]=decodeAbiParameters(parseAbiParameters('uint256,bytes32[],uint256[],bool[]'),low.memo);assert.equal(keys.length,0);
  const resumed=await e.call(e.layered,'quote',[...args,low.memo]);
  assert.equal(resumed.evaluationComplete,true);assert.equal(resumed.quote.amountIn,1000n);assert.ok(resumed.probes>0n);
});

test('EO skips only a strictly dominated hook-free bound and still quotes arbitrary hooks',async()=>{
  const e=await boundedSetup();let result=await e.quote(e.r,true);
  assert.equal(result.quote.amountIn,1000n);assert.equal(result.boundedSkips,1n);assert.equal(result.probes,1n);
  e.r.legs.push(e.hooked(50));e.r.groups[0].roots.push(2);e.r.groups[0].nodes.push({leg:2,next:[]});
  result=await e.quote(e.r,true);
  assert.equal(result.quote.amountIn,500n);assert.equal(result.boundedSkips,1n);assert.deepEqual(result.groups[0].path,[2n]);
  // A tied optimistic bound must still be quoted, including hash tie resolution.
  await e.call(e.costly,'setPrice',[1n<<96n]);
  result=await e.quote(e.r,true);assert.equal(result.boundedSkips,0n);assert.equal(result.probes,3n);
});

test('an empty failure under the full probe allowance does not freeze the group cursor',async()=>{
  const e=await boundedSetup(),empty=await e.deploy('EmptyQuoteAdapter');
  e.r.legs=[{...e.hooked(50),adapter:empty.address},e.hooked(100)];
  const q=await e.quote(e.r,true);
  assert.equal(q.evaluationComplete,true);assert.equal(q.nextGroup,1n);assert.equal(q.failures,1n);
  assert.equal(q.quote.amountIn,1000n);assert.deepEqual(q.groups[0].path,[1n]);
});

test('EO does not apply a global prefix bound after a hook-dependent suffix',async()=>{
  const e=await boundedSetup();
  // Conservative eligibility: a suffix hook may alter a preceding pool's state.
  const changed=await e.deploy('BoundPool',[1n<<95n,100n]);
  e.r.legs=[e.v3(e.cheap),e.v3(changed,101,104),e.hooked(50,104,105),e.hooked(60,104,105)];
  e.r.tokenOut=coin(105);e.r.legs[0].tokenOut=coin(105);
  e.r.groups=[{currencies:[coin(101),coin(105)],roots:[0],nodes:[{leg:0,next:[]}]},
    {currencies:[coin(101),coin(104),coin(105)],roots:[0,1],nodes:[{leg:2,next:[2]},{leg:3,next:[2]},{leg:1,next:[]}]}];
  const result=await e.quote(e.r,true);
  assert.equal(result.quote.amountIn,500n);assert.equal(result.boundedSkips,0n);assert.equal(result.winningGroup,1n);
});

test('EO fee-only runtime recognition is opt-in, context-bound and keeps unknown hooks',async()=>{
  const e=await boundedSetup(),hook=await e.deploy('FeeOnlyMock'),known=await e.deploy('KnownFeeLayered');
  const infinity=(manager,hookAddress=hook.address,data='0x',a=101,b=103)=>({tokenIn:coin(a),tokenOut:coin(b),adapter:e.adapter.address,protocol:4,context:'0x',
    data:encodeAbiParameters(parseAbiParameters('((address currency0,address currency1,address hooks,address poolManager,uint24 fee,bytes32 parameters) key,bytes hookData)'),
      [{key:{currency0:coin(a),currency1:coin(b),hooks:hookAddress,poolManager:manager.address,fee:8388608,parameters:'0x'+'00'.repeat(32)},hookData:data}])});
  e.r.legs[1]=infinity(e.costly);
  const ordinary=await e.quote(e.r,true);assert.equal(ordinary.boundedSkips,0n); // Mock code is not an official hash.
  const executor=await e.call(e.fixed,'executor');
  const run=r=>e.call(known,'quote',[r,e.fixed.address,executor,4_000_000n,true,0n,'0x'],{gasLimit:50_000_000n});
  let q=await run(e.r);assert.equal(q.boundedSkips,1n);assert.deepEqual(q.quote,ordinary.quote);
  const unknown=await e.deploy('BoundPool',[1n<<95n,50n]);
  e.r.legs[1]=infinity(unknown,coin(12345));q=await run(e.r);assert.equal(q.boundedSkips,0n);assert.equal(q.quote.amountIn,500n);
  e.r.legs[1]=infinity(unknown,hook.address,'0x01');q=await run(e.r);assert.equal(q.boundedSkips,0n);assert.equal(q.quote.amountIn,500n);
});

test('EO recognized fee-only suffix allows the same conservative input bound',async()=>{
  const e=await boundedSetup(),hook=await e.deploy('FeeOnlyMock'),known=await e.deploy('KnownFeeLayered');
  const inf=(a,b)=>({tokenIn:coin(a),tokenOut:coin(b),adapter:e.adapter.address,protocol:4,context:'0x',
    data:encodeAbiParameters(parseAbiParameters('((address currency0,address currency1,address hooks,address poolManager,uint24 fee,bytes32 parameters) key,bytes hookData)'),
      [{key:{currency0:coin(a),currency1:coin(b),hooks:hook.address,poolManager:e.cheap.address,fee:8388608,parameters:'0x'+'00'.repeat(32)},hookData:'0x'}])});
  e.r.legs=[e.v3(e.cheap,101,105),e.v3(e.costly,101,104),inf(104,105),e.hooked(150,104,105)];e.r.tokenOut=coin(105);
  e.r.groups=[{currencies:[coin(101),coin(105)],roots:[0],nodes:[{leg:0,next:[]}]},
    {currencies:[coin(101),coin(104),coin(105)],roots:[0,1],nodes:[{leg:2,next:[2]},{leg:3,next:[2]},{leg:1,next:[]}]}];
  const executor=await e.call(e.fixed,'executor');
  const before=await e.quote(e.r,true),q=await e.call(known,'quote',[e.r,e.fixed.address,executor,4_000_000n,true,0n,'0x'],{gasLimit:50_000_000n});
  assert.equal(before.boundedSkips,0n);assert.equal(q.boundedSkips,1n);assert.deepEqual(q.quote,before.quote);
});

test('EO spot bound rounds down in both directions and refuses unsafe arithmetic',async()=>{
  const e=await boundedSetup(), inspector=await e.deploy('BoundInspector');
  const q96=1n<<96n;
  for(const price of [1n<<32n,q96/7n,q96,q96*17n,(1n<<160n)-1n]){
    await e.call(e.cheap,'setPrice',[price]);
    for(const amount of [1n,1234567890123456789n,(1n<<128n)-1n])for(const reverse of [false,true]){
      const leg=e.v3(e.cheap,reverse?103:101,reverse?101:103);
      leg.data=encodeAbiParameters(parseAbiParameters('address,uint24'),[e.cheap.address,3000]);
      const lower=await e.call(inspector,'lower',[leg,amount]);
      const exact=reverse?amount*price*price*1000000n/(q96*q96*997000n):amount*q96*q96*1000000n/(price*price*997000n);
      assert.ok(lower<=exact,'A lower bound must not overestimate even at extreme prices');
    }
  }
  assert.equal(await e.call(inspector,'lower',[e.hooked(50),1000n]),0n);
  const contextual={...e.v3(e.cheap),context:'0x01'};
  assert.equal(await e.call(inspector,'lower',[contextual,1000n]),0n);
  assert.equal(await e.call(inspector,'lower',[e.v3({address:coin(999)}),1000n]),0n);
  assert.equal(await e.call(inspector,'lower',[e.hooked(0x800000,101,103,coin(0)),1000n]),0n);
});

test('V2 reserve bound cannot exclude a cheaper constant-product EO quote',async()=>{
  const e=await setup(),pool=await e.deploy('ReservePool'),inspector=await e.deploy('BoundInspector');
  const data=encodeAbiParameters(parseAbiParameters('address'),[pool.address]);
  for(const [a,b] of [[1000000n,3000000n],[1n,1n<<110n],[1n<<110n,1n]]){
    await e.call(pool,'set',[a,b]);
    for(const reverse of [false,true]){
      const leg={...e.request.legs[0],data,tokenIn:coin(reverse?103:101),tokenOut:coin(reverse?101:103)};
      const [rin,rout]=reverse?[b,a]:[a,b];
      for(const amount of [1n,rout/2n].filter(n=>n>0n&&n<rout)){
        const lower=await e.call(inspector,'lower',[leg,amount]);
        // Protocol EO at zero and nonzero fee must both be >= the bound.
        for(const fee of [0n,25n]){
          const exact=rin*amount*10000n/((rout-amount)*(10000n-fee))+1n;
          assert.ok(lower<=exact);
        }
      }
    }
  }
  const leg={...e.request.legs[0],data,tokenOut:coin(103)};
  for(const [a,b] of [[0n,0n],[1n<<112n,1n]]){
    await e.call(pool,'set',[a,b]);assert.equal(await e.call(inspector,'lower',[leg,1000n]),0n);
  }
  await e.call(pool,'set',[1000n,2000n]);
  assert.equal(await e.call(inspector,'lower',[{...leg,context:'0x01'},1000n]),0n);
  assert.equal(await e.call(inspector,'lower',[leg,(1n<<256n)-1n]),0n);
});
