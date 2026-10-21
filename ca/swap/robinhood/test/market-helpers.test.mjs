import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { encodeAbiParameters, parseAbiParameters, keccak256 } from 'viem';
import { compile, ROOT } from '../scripts/compile.mjs';
import { localVM, ZERO, USER, OTHER } from './vm.mjs';

const build = compile({ tests: true, root: path.resolve(ROOT, '..'), transformInput(input) {
  for (const file of Object.keys(input.sources)) if (file.includes('/test/') && !file.endsWith('/MarketMocks.sol')) delete input.sources[file];
  const fields=['abi','evm.bytecode.object','evm.deployedBytecode.object'];
  input.settings.outputSelection=Object.fromEntries(Object.keys(input.sources).filter(f=>f.endsWith('/MarketMocks.sol')||f.includes('/market-lens/')).map(f=>[f,{'*':fields}]));
  return input;
} });
const source = reader => ({ reader, version: 1, registry: OTHER, config: '0x' });
const req = token => ({ token, hints: [] });
const sourceTypes = parseAbiParameters('(address reader,uint16 version,address registry,bytes config)[]');

for (const immutable_ of [true,false]) test(`Metric price uses official whole-token reference with ${immutable_?'immutable':'mutable'} provider, isolates failed feeds`, async () => {
  const e=await setup(), a=await e.deploy('MarketMockToken',[18]), b=await e.deploy('MarketMockToken',[6]);
  // Metric does not impose address ordering; ERC-20 decimals must not scale the provider ratio.
  const [token0,token1]=[a.address,b.address].sort().reverse();
  const factory=await e.deploy('MetricPriceMockFactory'), provider=await e.deploy('MetricPriceMockProvider',[token0,token1]);
  const market=await e.deploy('MetricPriceMockPool',[factory.address,token0,token1,provider.address,immutable_]);
  await e.call(factory,'register',[market.address,true]);
  const pool={protocol:7,factory:factory.address,pool:market.address,manager:ZERO,stateView:ZERO,key:{currency0:ZERO,currency1:ZERO,fee:0,tickSpacing:0,hooks:ZERO},parameters:'0x'+'00'.repeat(32)};
  const cfg={markets:[],wrappedNative:OTHER,nativeDecimals:18,anchors:[],anchorsPath:[]};
  const [c]=await e.call(e.classifier,'classifyTokens',[[req(token0)],[]]);
  const request={token:token0,snapshot:{provided:true,chainId:4663n,lens:e.lens.address,sourcesRevision:keccak256(encodeAbiParameters(sourceTypes,[[]])),classification:c},path:[pool]};
  const reverse={...request,token:token1,snapshot:{...request.snapshot,classification:{...c,token:token1}}};
  const values=await e.call(e.price,'getTokenPrices',[[request,reverse,request],cfg],{from:ZERO});
  assert.deepEqual(values.map(v=>Number(v.quotePrice.mantissa)*10**v.quotePrice.exponent10),[2,0.5,2]);
  assert.equal(await e.call(provider,'reads'),1n,'one provider read for duplicate pools');
  for(const mode of [1,2]){
    await e.call(provider,'set',[mode]);
    const [result]=await e.call(e.price,'getTokenPrices',[[request],cfg],{from:ZERO});assert.equal(result.quoteValid,false);
  }
  await e.call(provider,'set',[0]);
  await assert.rejects(e.call(e.price,'observePool',[pool,18]));
  await assert.rejects(e.call(e.price,'observePool',[{...pool,factory:OTHER},18],{from:ZERO}));
  await e.call(factory,'register',[market.address,false]);
  await assert.rejects(e.call(e.price,'observePool',[pool,18],{from:ZERO}));
});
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

test('Flap graduates into configured V2 or V3 pools and rejects foreign factories, currencies and unregistered pools', async () => {
  const e = await setup(), flap = await e.deploy('FlapReader'), portal = await e.deploy('MarketMockGraduatedFlap');
  const v2 = await e.deploy('MarketMockFactory'), v3 = await e.deploy('MarketMockV3Factory');
  const v2Pool = await e.call(v2, 'create', [USER, OTHER]), v3Pool = await e.call(v3, 'create', [USER, OTHER]);
  const legacyConfig = encodeAbiParameters(parseAbiParameters('(uint8,address,address)'), [[8, v2.address, OTHER]]);
  const config = encodeAbiParameters(parseAbiParameters('(uint8,address,address,address)'), [[8, v2.address, OTHER, v3.address]]);
  const s = { ...source(flap.address), registry: portal.address, config };
  for (const bytes of [legacyConfig, config]) {
    await e.call(portal, 'setPool', [v2Pool]);
    const c = await e.call(flap, 'probe', [USER, { ...s, config: bytes }]);
    assert.equal(c.executionProtocol, 1); assert.equal(c.pool.pool, v2Pool);
    assert.equal(c.quoteToken, OTHER); assert.equal(c.launchStage, 3); assert.equal(c.canBuy, true);
  }
  await e.call(portal, 'setPool', [v3Pool]);
  const [c] = await e.call(e.classifier, 'classifyTokens', [[req(USER)], [s]]);
  assert.equal(c.readStatus, 1); assert.equal(c.executionProtocol, 2); assert.equal(c.pool.protocol, 2);
  assert.equal(c.pool.factory, v3.address); assert.equal(c.pool.key.fee, 10000); assert.equal(c.pool.pool, v3Pool);
  assert.equal(c.marketRef.protocol, 2); assert.equal(c.quoteToken, OTHER); assert.equal(c.launchStage, 3);
  const [details] = await e.call(e.lens, 'refreshMarkets', [[c.marketRef], ZERO]);
  assert.equal(details.classification.executionProtocol, 2); assert.equal(details.progressBps, 10000);
  await assert.rejects(e.call(flap, 'probe', [USER, { ...s, config: legacyConfig }]));
  // A pool from another factory cannot opt into the configured V3 source.
  const foreign = await e.deploy('MarketMockV3Factory'), foreignPool = await e.call(foreign, 'create', [USER, OTHER]);
  await e.call(portal, 'setPool', [foreignPool]); await assert.rejects(e.call(flap, 'probe', [USER, s]));
  // Correct factory with the wrong quote currency is not this token's graduation market.
  const wrongPair = await e.call(v3, 'create', [USER, flap.address]);
  await e.call(portal, 'setPool', [wrongPair]); await assert.rejects(e.call(flap, 'probe', [USER, s]));
  // The factory must still register this exact pool at its fee tier.
  await e.call(v3, 'create', [USER, OTHER]);
  await e.call(portal, 'setPool', [v3Pool]); await assert.rejects(e.call(flap, 'probe', [USER, s]));
});
test('ordinary V2 price reuses valid NotMatched snapshot, corrects decimals and does not require a USD oracle',async()=>{
  const e=await setup();const a=await e.deploy('MarketMockToken',[18]),b=await e.deploy('MarketMockToken',[6]);
  const factory=await e.deploy('MarketMockFactory');const pair=await e.call(factory,'create',[a.address,b.address]);
  const p=e.at('MarketMockPair',pair),zero0=a.address.toLowerCase()<b.address.toLowerCase();
  await e.call(p,'set',zero0?[10n**18n,2n*10n**6n]:[2n*10n**6n,10n**18n]);
  await e.call(e.reader,'configure',[4n,1n,1]);const sources=[source(e.reader.address)];
  const [c]=await e.call(e.classifier,'classifyTokens',[[req(a.address)],sources]);
  await e.call(e.reader,'configure',[1n,1n,1]); // A second classification would now fail.
  const pool={protocol:1,factory:factory.address,pool:pair,manager:ZERO,stateView:ZERO,key:{currency0:ZERO,currency1:ZERO,fee:0,tickSpacing:0,hooks:ZERO},parameters:'0x'+'00'.repeat(32)};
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

for (const protocol of [2, 3]) test(`verified V${protocol + 1} fundraising pools retain initialized prices at zero active liquidity`, async () => {
  const e = await setup(), a = await e.deploy('MarketMockToken', [18]), b = await e.deploy('MarketMockToken', [18]);
  const key = { currency0: ZERO, currency1: ZERO, fee: 0, tickSpacing: 0, hooks: ZERO };
  let pool, set;
  if (protocol === 2) {
    const factory = await e.deploy('MarketMockV3Factory'), address = await e.call(factory, 'create', [a.address, b.address]);
    pool = { protocol, factory: factory.address, pool: address, manager: ZERO, stateView: ZERO, key, parameters:'0x'+'00'.repeat(32) };
    set = (sqrt, l) => e.call(e.at('MarketMockV3Pool', address), 'set', [sqrt, l]);
  } else {
    const manager = await e.deploy('MarketMockManager'), tokens = [a.address, b.address].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
    pool = { protocol, factory: ZERO, pool: ZERO, manager: manager.address, stateView: ZERO, parameters:'0x'+'00'.repeat(32),
      key: { ...key, currency0: tokens[0], currency1: tokens[1], fee: 10000, tickSpacing: 200 } };
    set = (sqrt, l) => e.call(manager, 'set', [pool.key, sqrt, l]);
  }
  await set(2n ** 96n, 0n);
  await e.call(e.reader, 'setPool', [pool, b.address]);
  const sources = [source(e.reader.address)], cfg = { markets: sources, wrappedNative: OTHER, nativeDecimals: 18, anchors: [], anchorsPath: [] };
  const [c] = await e.call(e.classifier, 'classifyTokens', [[req(a.address)], sources]);
  const snapshot = { provided: true, chainId: 4663n, lens: e.lens.address,
    sourcesRevision: keccak256(encodeAbiParameters(sourceTypes, [sources])), classification: c };
  const request = { token: a.address, snapshot, path: [pool] };
  const ordinary = { ...request, snapshot: { ...snapshot, classification: { ...c, readStatus: 0, validFields: 1n } } };
  for (const batch of [[ordinary, request], [request, ordinary]]) {
    const values = await e.call(e.price, 'getTokenPrices', [batch, cfg]);
    for (let i = 0; i < batch.length; i++) assert.equal(values[i].quoteValid, batch[i] === request);
  }
  const [value, fallback] = await e.call(e.price, 'getTokenPrices', [[request, { ...request, path: [] }], cfg]);
  assert.equal(value.status, 5); assert.equal(value.quoteToken, b.address);
  assert.equal(Number(value.quotePrice.mantissa) * 10 ** value.quotePrice.exponent10, 1);
  assert.deepEqual(fallback, value);
  await assert.rejects(e.call(e.price, 'observePool', [pool, 18]));
  // A client snapshot cannot retain the waiver after graduation or a market identity change.
  for (const [id, stage] of [[1n, 3], [2n, 1]]) {
    await e.call(e.reader, 'configure', [0n, id, stage]);
    const [stale] = await e.call(e.price, 'getTokenPrices', [[request], cfg]);
    assert.equal(stale.quoteValid, false);
  }
  await e.call(e.reader, 'configure', [0n, 1n, 1]);
  const missingSource = { ...request, snapshot: { ...snapshot, sourcesRevision: keccak256(encodeAbiParameters(sourceTypes, [[]])) } };
  const [unconfigured] = await e.call(e.price, 'getTokenPrices', [[missingSource], { ...cfg, markets: [] }]);
  assert.equal(unconfigured.quoteValid, false);
  await set(0n, 0n);
  const [uninitialized] = await e.call(e.price, 'getTokenPrices', [[request], cfg]);
  assert.equal(uninitialized.quoteValid, false);
  await set(2n ** 96n, 1n);
  const [active] = await e.call(e.price, 'getTokenPrices', [[ordinary], cfg]);
  assert.equal(active.quoteValid, true);
});
