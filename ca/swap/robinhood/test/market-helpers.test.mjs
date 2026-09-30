import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeAbiParameters, parseAbiParameters, keccak256 } from 'viem';
import { compile } from '../scripts/compile.mjs';
import { localVM, ZERO, USER, OTHER } from './vm.mjs';

const build = compile({ tests: true });
const source = reader => ({ reader, version: 1, registry: OTHER, config: '0x' });
const req = token => ({ token, hints: [] });
const sourceTypes = parseAbiParameters('(address reader,uint16 version,address registry,bytes config)[]');
async function setup() {
  const { artifacts } = await build; const e = await localVM(artifacts);
  const lens = await e.deploy('MarketLens'); const classifier = await e.deploy('PoolClassifier', [lens.address]);
  const price = await e.deploy('TokenPriceLens', [lens.address, classifier.address]);
  const reader = await e.deploy('MarketMockReader');
  return { ...e, lens, classifier, price, reader };
}
test('classification isolates reverting, gas-burning and malformed sources; preserves batch order and conflicts', async () => {
  const e = await setup(); const bad = await e.deploy('MarketMockReader');
  for (const mode of [1n, 2n, 3n]) {
    await e.call(bad, 'configure', [mode, 2n, 1]);
    const r = await e.call(e.classifier, 'classifyTokens', [[req(USER), req(OTHER), req(USER)], [source(bad.address), source(e.reader.address)]]);
    assert.deepEqual(r.map(c => c.readStatus), [1,1,1]);
    assert.equal(r[0].token, USER); assert.equal(r[1].token, OTHER); assert.deepEqual(r[0],r[2]);
    const failed = await e.call(e.classifier, 'classifyTokens', [[req(USER)], [source(bad.address)]]);
    assert.equal(failed[0].readStatus, 2); assert.equal(failed[0].validFields, 0n);
  }
  await e.call(bad, 'configure', [0n, 2n, 1]);
  const conflict = await e.call(e.classifier,'classifyTokens',[[req(USER)],[source(e.reader.address),source(bad.address)]]);
  assert.equal(conflict[0].readStatus,3); assert.equal(conflict[0].validFields,0n);
  await e.call(bad,'configure',[4n,2n,1]);
  const normal = await e.call(e.classifier,'classifyTokens',[[req(USER)],[source(bad.address)]]);
  assert.equal(normal[0].readStatus,0); assert.equal(normal[0].validFields,1n);
});
test('details separate account quota and refresh identity without accepting foreign chain references', async () => {
  const e=await setup(); const s=[source(e.reader.address)];
  const [c]=await e.call(e.classifier,'classifyTokens',[[req(USER)],s]);
  const [publicInfo]=await e.call(e.lens,'refreshMarkets',[[c.marketRef],ZERO]);
  const [privateInfo]=await e.call(e.lens,'refreshMarkets',[[c.marketRef],USER]);
  assert.equal(publicInfo.classification.validFields & 4096n,0n);assert.equal(privateInfo.accountQuota,42n);
  await e.call(e.reader,'configure',[0n,2n,3]);
  const [changed]=await e.call(e.lens,'refreshMarkets',[[c.marketRef],ZERO]);
  assert.equal(changed.classification.launchStage,3);assert.notEqual(changed.classification.marketRef.marketId,c.marketRef.marketId);
  const [foreign]=await e.call(e.lens,'refreshMarkets',[[{...c.marketRef,chainId:1n}],ZERO]);
  assert.equal(foreign.classification.readStatus,2);
});
test('Flap only treats exact TokenNotFound(token) as not matched',async()=>{
  const e=await setup();const flap=await e.deploy('FlapReader'), portal=await e.deploy('MarketMockPortal');
  const s={...source(flap.address),registry:portal.address,config:encodeAbiParameters(parseAbiParameters('(uint8,address,address)'),[[8,OTHER,USER]])};
  for(const mode of [0n,1n,2n,3n]){
    await e.call(portal,'set',[mode]);
    const [c]=await e.call(e.classifier,'classifyTokens',[[req(USER)],[s]]);
    assert.equal(c.readStatus,mode===0n?0:2);
  }
});
test('ordinary V2 price reuses valid NotMatched snapshot, corrects decimals and does not require a USD oracle',async()=>{
  const e=await setup();const a=await e.deploy('MarketMockToken',[18]),b=await e.deploy('MarketMockToken',[6]);
  const factory=await e.deploy('MarketMockFactory');const pair=await e.call(factory,'create',[a.address,b.address]);
  const p=e.at('MarketMockPair',pair),zero0=a.address.toLowerCase()<b.address.toLowerCase();
  await e.call(p,'set',zero0?[10n**18n,2n*10n**6n]:[2n*10n**6n,10n**18n]);
  await e.call(e.reader,'configure',[4n,1n,1]);const sources=[source(e.reader.address)];
  const [c]=await e.call(e.classifier,'classifyTokens',[[req(a.address)],sources]);
  await e.call(e.reader,'configure',[1n,1n,1]); // A second classification would now fail.
  const pool={protocol:1,factory:factory.address,pool:pair,manager:ZERO,stateView:ZERO,key:{currency0:ZERO,currency1:ZERO,fee:0,tickSpacing:0,hooks:ZERO}};
  const r={token:a.address,snapshot:{provided:true,chainId:4663n,lens:e.lens.address,sourcesRevision:keccak256(encodeAbiParameters(sourceTypes,[sources])),classification:c},path:[pool]};
  const cfg={markets:sources,wrappedNative:OTHER,nativeDecimals:18,anchors:[],anchorsPath:[]};
  const [value,duplicate]=await e.call(e.price,'getTokenPrices',[[r,r],cfg]);
  assert.equal(value.status,5);assert.equal(value.quoteValid,true);assert.equal(value.usdValid,false);
  assert.ok(Math.abs(Number(value.quotePrice.mantissa)*10**value.quotePrice.exponent10-2)<1e-14);assert.deepEqual(value,duplicate);
  const [unknown]=await e.call(e.price,'getTokenPrices',[[{...r,snapshot:{...r.snapshot,sourcesRevision:'0x'+'11'.repeat(32)}}],cfg]);
  assert.equal(unknown.status,3);assert.equal(unknown.quoteValid,false);
  await e.call(p,'set',[0n,1n]);const [empty]=await e.call(e.price,'getTokenPrices',[[r],cfg]);assert.equal(empty.quoteValid,false);
});
test('scientific prices preserve extreme ticks, reverse direction and non-18 decimals',async()=>{
  const e=await setup();const h=await e.deploy('MarketMathHarness');
  for(const sqrt of [4295128739n,2n**96n,1461446703485210103287273052203988822378723970341n])for(const direction of [false,true]){
    const p=await e.call(h,'sqrtPrice',[sqrt,direction,6,18]);
    const rational=direction?Number(sqrt)**2/Number(2n**192n):Number(2n**192n)/Number(sqrt)**2;
    const expected=rational*1e-12; const actual=Number(p.mantissa)*10**p.exponent10;
    assert.ok(p.mantissa>=10n**17n&&p.mantissa<10n**18n); assert.ok(Math.abs(actual/expected-1)<1e-14);
  }
});
