// Read-only source and quote audit. Public RPC only; no wallet, env files or product changes.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { encodeAbiParameters, encodeFunctionData, decodeFunctionResult, keccak256, parseUnits, toHex } from 'viem';

const root = new URL('../../.tmp/pool-source-audit/', import.meta.url);
const sources = ['dexscreener', 'geckoterminal', 'dexpaprika', 'directory'];
const samples = [
  ['BACKED', '0x7168563b0e70124f0c7c0cf2f13a8d1861baf4a5'],
  ['V2-sample', '0x5d102d1e69e77591d486aa4f663b3645151bbdf6'],
  ['V3-sample', '0x0e0d2c89a5a019fe1cf762e5e33187631dacc21b'],
  ['AI-hook', '0x2e8c31162b855a2ffa90f6f8634643ad6f111e18'],
];
const manager = '0x8366a39cc670b4001a1121b8f6a443a643e40951';
const addr = (value) => typeof value === 'string' && /^0x[0-9a-f]{40}$/i.test(value) ? value.toLowerCase() : null;
const poolId = (value) => typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : null;
const usd = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const precisionJson = (raw) => JSON.parse(raw.replace(/"(?:\\.|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
  (token) => token[0] === '"' ? token : `"${token}"`));
function goPlusPools(body, token) {
  assert.equal(body.code, 1, 'GoPlus business failure');
  const record = Object.entries(body.result ?? {}).find(([key]) => key.toLowerCase() === token.toLowerCase())?.[1];
  assert(record, 'GoPlus token missing');
  assert(Array.isArray(record.dex), 'GoPlus dex missing');
  return record.dex;
}

// Retained historical directory probes must not infer an endpoint from current Transit configuration.
function legacyDirectoryEndpoint() {
  const i = process.argv.indexOf('--endpoint');
  assert(i >= 0 && process.argv[i + 1], 'Legacy directory audit requires --endpoint; use --worker for current sources');
  return process.argv[i + 1];
}

// Build the real browser transport and optional read-only candidate/quote pipeline.
// Uses an explicit public RPC only; no app node configuration, wallet or environment file.
async function workerProbe() {
  const { build } = await import('vite'), { chromium } = await import('@playwright/test'), { createServer } = await import('node:http');
  const directory = fileURLToPath(root), buildDir = path.join(directory, 'worker-build');
  const arg = (name, fallback) => { const index = process.argv.indexOf(name);return index < 0 ? fallback : process.argv[index + 1]; };
  const rpcUrl = arg('--rpc', 'https://rpc.mainnet.chain.robinhood.com'), rpcAddress = new URL(rpcUrl);
  assert(rpcAddress.protocol === 'https:' && !rpcAddress.username && !rpcAddress.password && !rpcAddress.search && !rpcAddress.hash, 'Use a public HTTPS RPC without credentials or query parameters');
  // Compare committed business logic without resetting the working tree or reading runtime secrets.
  const sourceRef = arg('--source-ref', '');
  const overlays = new Map();
  if (sourceRef) {
    assert(/^[0-9a-f]{7,40}$/i.test(sourceRef), 'Source ref must be a commit hash');
    const cwd = fileURLToPath(new URL('../../', import.meta.url));
    const changed = execFileSync('git', ['diff', '--name-only', sourceRef, '--', 'src/'], { cwd, encoding: 'utf8' }).trim().split(/\r?\n/);
    for (const file of changed.filter((file) => /\.tsx?$/.test(file) && !file.toLowerCase().includes('.env'))) {
      overlays.set(path.resolve(cwd, file).replaceAll('\\', '/').toLowerCase(),
        execFileSync('git', ['show', `${sourceRef}:${file}`], { cwd, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }));
    }
  }
  const sourcePlugin = () => ({ name: 'audit-committed-source', enforce: 'pre',
    load(id) { return overlays.get(id.split('?')[0].replaceAll('\\', '/').toLowerCase()) ?? null; } });
  const token = addr(arg('--token', samples[0][1]));assert(token, 'Invalid token');
  const inputToken = addr(arg('--input-token', '0x5fc5360d0400a0fd4f2af552add042d716f1d168'));
  const inputDecimals = Number(arg('--input-decimals', 6));
  assert(inputToken && Number.isInteger(inputDecimals) && inputDecimals >= 0 && inputDecimals <= 255, 'Invalid input token/decimals');
  let block = arg('--block', 'latest');
  if (block === 'current') {
    const response = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) });
    assert(response.ok, `Public RPC block lookup HTTP ${response.status}`);
    block = (await response.json()).result;
  }
  assert(block === 'latest' || /^0x[0-9a-f]+$/i.test(block), 'Invalid block');
  const candidateArtifact = process.argv.includes('--candidate-artifact')
    ? JSON.parse(await readFile(new URL('../../ca/swap/robinhood/artifacts/CandidatePools.json', import.meta.url), 'utf8')) : undefined;
  await mkdir(directory, { recursive: true });
  const module = '/src/ecosystems/evm/features/swap/modes/swap-aggregator';
  const domain = '/src/ecosystems/evm/domains/swap-aggregator';
  await writeFile(path.join(directory, 'worker-probe.ts'), `
import { createPoolSourceService } from '${module}/pool-sources/service';
import { subgraphSources } from '${module}/pool-sources/subgraph/config';
import { robinhoodSourceProfile, ROBINHOOD_DISCOVERY_POLICY } from '${module}/config/robinhood';
import { getPoolSourceProfile } from '${module}/pool-sources/profiles';
import { loadEvmChainFeatureProfiles } from '/src/ecosystems/evm/config/chain-feature-profiles';
import { createSourceDiscovery, makeSourceRequest } from '${module}/source-discovery';
import { sourceFastRoutes } from '${module}/source-fast-routes';
import { poolIdentityCache } from '${domain}/pool-identity-cache';
import { createWorkerComparisonQuoteSource as createAggregatorModeQuoteSource } from '/ca/swap/shared/worker-comparison-source';
import { estimateAmountOut } from '/src/ecosystems/evm/domains/quotes/quote-estimate';
import { getSwapRefreshIntervalMs } from '/src/ecosystems/evm/config/quote-lifetime';
import { getTokenPrices } from '${module}/market-prices';
import { pricePath, pricePoolScope } from '${domain}/price-pools';
import { prepareMarketSelection } from '${module}/selection';
import { createDiscoveryRequest } from '${domain}/candidate-request';
import { EMPTY_BOUNDARY } from '${domain}/candidate-request';
import { AggregatorClient } from '${domain}/client';
import { getAggregatorDeployment } from '${domain}/config';
import { ROBINHOOD_AGGREGATOR_DEPLOYMENT } from '${domain}/deployments/robinhood';
import { selectAmountAwareCandidates } from '${module}/candidate-selection';
import { createAmountRouteSelector } from '${module}/amount-route-selection';
import { ROBINHOOD_V2_FEE_PIPS, ROBINHOOD_POOL_INIT_CODE_HASHES, ROBINHOOD_AGGREGATOR_SOURCES } from '${domain}/config/robinhood/sources';
import { MarketClient, getMarketClient } from '${domain}/market-client';
import { getMarketConfig } from '${domain}/market-config';
import { mapMarketDetails } from '${domain}/market-mapper';
import { resolveMarketTaxes } from '/src/ecosystems/evm/domains/trading/market-tax';
import { calculateUsdValuation } from '/src/ecosystems/evm/domains/market/usd-valuation';
import { marketBoundary, marketPool, marketDiscoveryTokens } from '${domain}/market-mapper';
import { toHex, decodeFunctionData, encodeFunctionData, decodeFunctionResult, parseAbi, parseUnits } from 'viem';
import { PATH_QUOTER_ABI } from '${domain}/abi/PathQuoter';
import { MULTICALL3_READ_ABI } from '/src/ecosystems/evm/domains/rpc/read-multicall';
import { POOL_SNAPSHOTS_ABI } from '${domain}/abi/PoolSnapshots';
import { POOL_SNAPSHOT_PAGE_ABI } from '${domain}/abi/PoolSnapshotPage';
import { POOL_IDENTITY_PAGE_ABI } from '${domain}/abi/PoolIdentityPage';
import { FIXED_QUOTER_ABI } from '${domain}/abi/FixedRouteQuoter';
import { POOL_CLASSIFIER_ABI } from '${domain}/abi/PoolClassifier';
import { TOKEN_PRICE_LENS_ABI } from '${domain}/abi/TokenPriceLens';
window.runAudit = async ({ token, inputToken, inputDecimals, quote, market, flow, warmup, takeover, diagnose, comparePools, localCandidates, block, proxyChain, configuredProfile, quote3Only, sourceTimeout, fastRoutes, candidateRuntime, rpcUrl }) => {
  if (proxyChain) {
    const fixtures = {
      1: ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',6,'0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',18],
      56: ['0x55d398326f99059ff775485246999027b3197955',18,'0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',18],
      8453: ['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',6,'0x4200000000000000000000000000000000000006',18],
      42161: ['0xaf88d065e77c8cc2239327c5edb3a432268e5831',6,'0x82af49447d8a07e3bd95bd0d56f35241523fbab1',18],
    };
    const [tokenIn,decimalsIn,tokenOut,decimalsOut]=configuredProfile?[inputToken,inputDecimals,token,18]:fixtures[proxyChain];
    const subgraphs=subgraphSources(proxyChain);
    let profile=configuredProfile?getPoolSourceProfile(proxyChain):{chainId:proxyChain,revision:'proxy-audit',common:[tokenIn,tokenOut],hot:[],wrappedNative:tokenOut,
      subgraphs,transit:{endpoint:'https://api.muskswap.club/pools/quote'},networks:{},managers:subgraphs.flatMap(s=>s.manager?[s.manager]:[]),
      tokenDecimals:{[tokenIn]:decimalsIn,[tokenOut]:decimalsOut,'0x0000000000000000000000000000000000000000':18},lightMs:1000,cacheMs:30000,timeoutMs:sourceTimeout};
    if(quote3Only) profile={...profile,networks:{},subgraphs:[],transit:undefined,pancake:undefined};
    const service=createPoolSourceService(()=>profile),stages=[],start=performance.now();
    const subscribe=type=>new Promise(resolve=>service.subscribe({chainId:proxyChain,tokenIn,tokenOut,type,tokenDecimals:{[tokenIn]:decimalsIn,[tokenOut]:decimalsOut}},event=>{
      stages.push({type,ms:Math.round(performance.now()-start),pools:event.pools.length,pairs:event.pairs??[],unresolved:event.unresolved.length,sources:event.sources,
        ...(diagnose?{poolDetails:event.pools,unresolvedDetails:event.unresolved}:{}),
        protocols:(profile.subgraphs??[]).map(({protocol})=>({protocol,count:event.pools.filter(p=>p.protocol===protocol).length,
          withDepth:event.pools.filter(p=>p.protocol===protocol&&p.observations.length).length})),coverage:event.coverage});resolve();
    }));
    await Promise.all([subscribe('light'),subscribe('full')]);await subscribe('full');
    return {chainId:proxyChain,stages,rpcCalls:[],totalMs:Math.round(performance.now()-start),fallback:window.Worker===undefined};
  }
  await loadEvmChainFeatureProfiles(4663, ['tokens']);
  const profile = robinhoodSourceProfile(), start = performance.now(), rpcCalls = [], stages = [];
  if (candidateRuntime) ROBINHOOD_AGGREGATOR_DEPLOYMENT.identitySnapshots = true;
  const deployment = getAggregatorDeployment(4663), request = createDiscoveryRequest(4663, inputToken, token);
  const overrides = candidateRuntime ? { [deployment.contracts.CandidatePools]: { code: candidateRuntime } } : undefined;
  window.auditGasCalls = [];
  const candidateResults = [], originalDiscover = AggregatorClient.prototype.discover;
  AggregatorClient.prototype.discover = async function(...args) {
    const candidates = await originalDiscover.apply(this,args);
    candidateResults.push({ phase, pools:candidates.pools, depths:candidates.depths, states:candidates.depthStates,
      hasRoute:candidates.hasRoute, complete:candidates.discoveryComplete });
    return candidates;
  };
  const unitAmount = 10n ** BigInt(inputDecimals);
  let seq = 0, phase = 'selection';
  const rpc = { async call({ to, data, account, gas, value }) {
    const started = performance.now(), tx = { to, data, from: account, gas: toHex(gas ?? 50000000n), value: toHex(value ?? 0n) };
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 25000);
    const record = { to, rpcId: ++seq, startedMs: Math.round(started-start), ms: 0, operation: 'identity', phase };rpcCalls.push(record);
    try {
      for (const abi of [PATH_QUOTER_ABI, MULTICALL3_READ_ABI, POOL_SNAPSHOTS_ABI, POOL_SNAPSHOT_PAGE_ABI, POOL_IDENTITY_PAGE_ABI, FIXED_QUOTER_ABI, POOL_CLASSIFIER_ABI, TOKEN_PRICE_LENS_ABI]) try {
        const decoded = decodeFunctionData({ abi, data });record.operation = decoded.functionName;
        if (decoded.functionName === 'aggregate3') record.calls = decoded.args[0].length;
        if (decoded.functionName.startsWith('quoteRoutes')) {
          record.routes = decoded.args[0].routes.length;
          if (diagnose) record.routeDetails = decoded.args[0].routes;
        }
        if (decoded.functionName === 'readSnapshotPage') { record.pools=decoded.args[0].reduce((n,j)=>n+j.ids.length,0);record.cursor=decoded.args.slice(1).map(String);record.jobs=decoded.args[0]; }
        if (decoded.functionName === 'readPoolPage') { record.identities=decoded.args[1].length;record.pools=decoded.args[0].reduce((n,j)=>n+j.ids.length,0);record.cursor=decoded.args.slice(2).map(String); }
        break;
      } catch {}
      const params = overrides ? [tx,block,overrides] : [tx,block];
      window.auditGasCalls.push({ rpcId: record.rpcId, operation: record.operation, params });
      const response = await fetch(rpcUrl, { method:'POST', headers:{'content-type':'application/json'},
        signal: controller.signal, body:JSON.stringify({jsonrpc:'2.0',id:record.rpcId,method:'eth_call',params}) });
      if (!response.ok) throw new Error('RPC_HTTP_' + response.status);
      const body = await response.json();if (body.error) throw new Error(body.error.message);
      window.auditGasCalls.find(c => c.rpcId === record.rpcId).result = body.result;
      return { data: body.result };
    } catch (e) { record.error = String(e);throw e; } finally {clearTimeout(timer);record.ms = Math.round(performance.now()-started);}
  } };
  window.auditRpc = rpc;
  if (localCandidates) {
    const options={current:()=>true}, config=getMarketConfig(4663);
    let classification;
    if(market){
      const markets=await new MarketClient(config,rpc).classify([request.tokenIn,request.tokenOut]);
      const sources={v3Sources:ROBINHOOD_AGGREGATOR_SOURCES.v3Sources,initCodeHashes:ROBINHOOD_POOL_INIT_CODE_HASHES};
      options.boundaries={first:marketBoundary(markets[0],true,config.deployment,sources),last:marketBoundary(markets[1],false,config.deployment,sources)};
      options.discoveryTokens=marketDiscoveryTokens(markets);
      options.discoveryPools=markets.flatMap(c=>{const p=marketPool(c,sources);return p?[p]:[];});
      classification=markets.map(c=>({token:c.token,stage:c.launchStage,protocol:c.executionProtocol,quoteToken:c.quoteToken}));
    }
    let discovery=createSourceDiscovery(ROBINHOOD_DISCOVERY_POLICY);
    const client=new AggregatorClient(deployment,rpc,createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS));
    const sourceRequest=makeSourceRequest(request,4663,options);
    const prepare={context:{recipient:deployment.contracts.PathQuoter,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
    const quoteJobs=[];
    for(const name of ['cold','memory','persistent']){
      if(name==='persistent'){await poolIdentityCache.flush();poolIdentityCache.clearMemory();discovery=createSourceDiscovery(ROBINHOOD_DISCOVERY_POLICY);}
      phase=name;const before=rpcCalls.length,started=performance.now(),record={type:name};stages.push(record);
      try{
        const c=await discovery(request,client,options,profile,sourceRequest);
        record.candidateMs=Math.round(performance.now()-started);record.candidateRpc=rpcCalls.length-before;
        record.candidateCount=c.pools.length;record.hasRoute=c.hasRoute;record.identityIds=c.pools.map(p=>p.protocol===2?JSON.stringify(p.key):p.pool.toLowerCase()).sort();
        quoteJobs.push({record,selection:selectAmountAwareCandidates(c,1)});
      }catch(e){record.error=String(e);}
      record.totalMs=Math.round(performance.now()-started);record.rpcCalls=rpcCalls.length-before;
    }
    // Check memory reuse before EI/EO network latency can expire the snapshot.
    for(const {record,selection} of quoteJobs){
      phase=record.type;const started=performance.now(),before=rpcCalls.length;
      try{
        const quoteStarted=performance.now(),quotesBefore=rpcCalls.length;
        const ei=await client.search(selection,unitAmount,false,prepare);
        record.status=ei.status;record.amountOut=ei.quote.amountOut;record.evaluationComplete=ei.evaluationComplete;
        record.quoteMs=Math.round(performance.now()-quoteStarted);record.quoteRpc=rpcCalls.length-quotesBefore;
        if(ei.status===0){
          const eoStart=performance.now(),eoBefore=rpcCalls.length,eo=await client.search(selection,ei.quote.amountOut,true,prepare);
          record.eo={status:eo.status,amountIn:eo.quote.amountIn,complete:eo.evaluationComplete,rpc:rpcCalls.length-eoBefore,ms:Math.round(performance.now()-eoStart)};
        }
      }catch(e){record.error=String(e);}
      record.totalMs+=Math.round(performance.now()-started);record.rpcCalls+=rpcCalls.length-before;
    }
    await poolIdentityCache.flush();
    return JSON.parse(JSON.stringify({token,classification,stages,rpcCalls,hotCount:profile.hot.length,commonCount:profile.common.length,maxHops:request.maxHops},(_k,v)=>typeof v==='bigint'?v.toString():v));
  }
  if (flow) {
    // Actual registered mode factory; only the transport is redirected to a public
    // read-only endpoint by this isolated build, never the application's node file.
    const selected = await prepareMarketSelection(4663, request.tokenIn, request.tokenOut);
    const selectionRpc = rpcCalls.length, sourceEvents = [], service = createPoolSourceService(() => profile);
    const source = createAggregatorModeQuoteSource(undefined, service ? { subscribe(req, callback) {
      return service.subscribe(req, event => { sourceEvents.push({ ...event, receivedMs: Math.round(performance.now()-start) });callback(event); });
    } } : undefined);
    const base = { chainId:4663, inputToken:{chainId:4663,address:request.tokenIn,decimals:inputDecimals,symbol:'INPUT'},
      outputToken:{chainId:4663,address:token,decimals:18,symbol:'TEST'}, payAmount:'1',receiveAmount:'',
      quoteSide:'exactIn',slippageBps:100,feeMode:'FROM_INPUT' };
    if (diagnose) {
      const abi=parseAbi(['function decimals() view returns(uint8)','function symbol() view returns(string)']);
      for(const fn of ['decimals','symbol'])try{ const value=await rpc.call({to:token,data:encodeFunctionData({abi,functionName:fn})});
        base.outputToken[fn]=decodeFunctionResult({abi,functionName:fn,data:value.data}); }catch{}
    }
    const prices=[], priceJobs=[];
    const detailsJob=diagnose?getMarketClient(4663).inspect([selected.input,selected.output]).catch(error=>({error:String(error)})):undefined;
    const priceSnapshot=async label=>{
      const record={label,startedMs:Math.round(performance.now()-start)};prices.push(record);
      try { record.values=await getTokenPrices(4663,[base.inputToken,base.outputToken]);
        const config=getMarketConfig(4663);
        record.paths=[base.inputToken.address,token].map(t=>({token:t,path:pricePath(pricePoolScope(deployment),t,config.priceBases,config.priceSources.wrappedNative)}));
      }catch(e){record.error=String(e);}record.ms=Math.round(performance.now()-start);
    };
    const selection = new AbortController();let seed;
    if (warmup || takeover) {
      phase = 'seed';const before=rpcCalls.length, started=performance.now();const record={type:'seed'};stages.push(record);
      seed=source.selection.warmup(base,{signal:selection.signal,onRate:rate=>{record.rate=rate;}}).then(()=>{
        record.totalMs=Math.round(performance.now()-started);record.rpcCalls=rpcCalls.length-before;
      });
      if (takeover) {
        const deadline=performance.now()+30000;
        while (!rpcCalls.slice(before).some(r=>r.operation==='readSnapshotPage')) {
          if(performance.now()>deadline)throw new Error('Seed candidate request did not start');
          await new Promise(resolve=>setTimeout(resolve,10));
        }
      } else await seed;
    }
    let lastQuotedAt=0;
    for (const name of ['initial','repeat','refresh','amount']) {
      if(name==='refresh')await new Promise(resolve=>setTimeout(resolve,Math.max(0,lastQuotedAt+getSwapRefreshIntervalMs(4663,'quote')-Date.now())+10));
      phase = name;const before=rpcCalls.length, started=performance.now();
      const record={type:name};stages.push(record);
      const context={...base,payAmount:name==='amount'?'2':'1'};
      const rate=await source.selection.readRate(context);
      if(rate){record.localEstimate=estimateAmountOut(parseUnits(context.payAmount,inputDecimals).toString(),rate);record.localEstimateMs=Math.round(performance.now()-started);}
      const capture = result => { if(diagnose){ (record.updates??=[]).push({ms:Math.round(performance.now()-start),amountOut:result.outputAmount,
        routeHash:result.raw.routeHash,plan:result.raw.quote.plan,route:result.preview.route,taxScopes:result.presentation?.taxScopes});
        priceJobs.push(priceSnapshot(name+':quote')); } if (record.firstQuoteMs === undefined) { record.firstQuoteMs=Math.round(performance.now()-started);
        record.firstRpcCalls=rpcCalls.length-before;record.firstAmountOut=result.outputAmount; } };
      try {
        const task=source.quote(context,{requestKey:name,onProgress:capture});
        if(diagnose&&name==='initial')priceJobs.push(priceSnapshot('initial:pending'));
        const result = await task;capture(result);
        record.amountOut=result.outputAmount;record.routeHash=result.raw.routeHash;
        record.createdAt=result.raw.createdAt;lastQuotedAt=result.raw.createdAt;
      } catch (e) { record.error=String(e); }
      record.totalMs=Math.round(performance.now()-started);record.rpcCalls=rpcCalls.length-before;
    }
    await seed;selection.abort();
    let directPrices, marketInfo, feePolicy, valuation;
    if(diagnose){await Promise.all(priceJobs);const config=getMarketConfig(4663);
      const tokens=[base.inputToken.address,token];
      directPrices=await getMarketClient(4663).prices(tokens,new Map(tokens.map(t=>[t,pricePath(pricePoolScope(deployment),t,config.priceBases,config.priceSources.wrappedNative)??[]])));
      marketInfo=await detailsJob;
      if(Array.isArray(marketInfo)){
        const details=mapMarketDetails(marketInfo,[base.inputToken,base.outputToken],'audit',new Map([[base.inputToken.address.toLowerCase(),inputDecimals],[token,base.outputToken.decimals]]));
        const initial=stages.find(s=>s.type==='initial'), last=initial.updates?.at(-1);
        feePolicy=resolveMarketTaxes({policy:details.taxPolicy,tokenIn:base.inputToken,tokenOut:base.outputToken,routeScopes:last?.taxScopes});
        valuation=calculateUsdValuation({tokenIn:base.inputToken,tokenOut:base.outputToken,impactAmountInUnits:unitAmount.toString(),impactAmountOutUnits:initial.amountOut,
          knownTransactionTaxBps:feePolicy.valuationTaxBps,prices:prices.at(-1)?.values??{}});
      }
    }
    return JSON.parse(JSON.stringify({token,metadata:base.outputToken,classification:diagnose?selected:undefined,sourceEvents,candidateResults,
      prices:diagnose?prices:undefined,directPrices,marketInfo,feePolicy,valuation,fallback:window.Worker===undefined,selectionRpc,stages,rpcCalls,totalMs:Math.round(performance.now()-start)},(_k,v)=>typeof v==='bigint'?v.toString():v));
  }
  const client = new AggregatorClient(deployment, rpc, createAmountRouteSelector(ROBINHOOD_V2_FEE_PIPS));
  const discovery = createSourceDiscovery(ROBINHOOD_DISCOVERY_POLICY), options = { current: () => true, tokenDecimals: { [request.tokenIn]: inputDecimals, [request.tokenOut]: 18 },
    boundaries: { ...ROBINHOOD_DISCOVERY_POLICY.boundaries(request.tokenIn, request.tokenOut) } };
  let classification;
  if (market) {
    const config = getMarketConfig(4663), markets = await new MarketClient(config, rpc).classify([request.tokenIn, request.tokenOut]);
    const sources = {v3Sources:ROBINHOOD_AGGREGATOR_SOURCES.v3Sources,initCodeHashes:ROBINHOOD_POOL_INIT_CODE_HASHES};
    const first = marketBoundary(markets[0],true,config.deployment,sources), last = marketBoundary(markets[1],false,config.deployment,sources);
    options.boundaries = { ...options.boundaries, ...(first ? {first} : {}), ...(last ? {last} : {}) };
    options.discoveryTokens = marketDiscoveryTokens(markets);
    options.discoveryPools = markets.flatMap(c => { const pool = marketPool(c, sources);return pool ? [pool] : []; });
    classification = markets.map(c=>({token:c.token,stage:c.launchStage,protocol:c.executionProtocol,quoteToken:c.quoteToken}));
  }
  const sourceRequest = makeSourceRequest(request, 4663, options);
  const service = createPoolSourceService(chain => chain === 4663 ? profile : undefined);
  let queue = Promise.resolve();
  const subscribe = type => new Promise(resolve => service.subscribe({ ...sourceRequest, type }, event => {
    const record = { type, ms:Math.round(performance.now()-start), pools:event.pools.length, unresolved:event.unresolved.length, sources:event.sources,
      coverage:event.coverage };stages.push(record);
    if (quote) queue = queue.then(async () => {
      const before = rpcCalls.length;
      try {
        if(fastRoutes){
          const graph=sourceFastRoutes(request,event,ROBINHOOD_POOL_INIT_CODE_HASHES,options.boundaries);
          if(!graph){record.skipped='No complete API identities yet';return;}
          const prepare={context:{recipient:deployment.contracts.PathQuoter,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}};
          const ei=await client.search(graph,unitAmount,false,prepare);
          record.quoteStatus=ei.status;record.amountOut=ei.quote.amountOut.toString();record.plan=ei.quote.plan;
          if(ei.status===0){const eo=await client.search(graph,ei.quote.amountOut,true,prepare);
            record.exactOutputStatus=eo.status;record.exactOutputInput=eo.quote.amountIn.toString();}
          return;
        }
        const c = await discovery(request, client, options, profile, sourceRequest, event);
        if(diagnose)record.poolDetails=c.pools.map((pool,i)=>({pool,depth:c.depths[i],snapshot:c.snapshots?.[i]}));
        record.candidates = c.pools.length;record.paths = c.currencyPaths;record.discoveryMs = Math.round(performance.now()-start);
        const found = await client.search(selectAmountAwareCandidates(c, 1), unitAmount, false,
          { context:{recipient:deployment.contracts.PathQuoter,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0} });
        record.eiMs=Math.round(performance.now()-start);record.quoteStatus=found.status;record.complete=found.evaluationComplete;record.pruned=found.prunedByK;
        if (found.status===0) { record.amountOut=found.quote.amountOut.toString();record.plan=JSON.parse(JSON.stringify(found.quote.plan,(_k,v)=>typeof v==='bigint'?v.toString():v));
          const eo = await client.requote(found.quote.plan,found.quote.amountOut,true,
            {context:{recipient:deployment.contracts.PathQuoter,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}});
          record.exactOutputInput=eo.amountIn.toString(); }
        if(comparePools&&event.type==='full'){
          record.poolComparisons=[];
          for(const pool of c.pools.filter(p=>[p.key.currency0.toLowerCase(),p.key.currency1.toLowerCase()].includes(token))){
            const other=pool.key.currency0.toLowerCase()===token?pool.key.currency1:pool.key.currency0;
            const item={pool};record.poolComparisons.push(item);
            const normalizedOther=other.toLowerCase()==='0x0000000000000000000000000000000000000000'?request.wrappedNative.toLowerCase():other.toLowerCase();
            const currencyPaths=c.currencyPaths?.filter(path=>path[path.length-2]?.toLowerCase()===normalizedOther).map(path=>path.slice(0,-1));
            try{const fixed=await client.search(selectAmountAwareCandidates({...c,currencyPaths,last:{...EMPTY_BOUNDARY,enabled:true,tokenIn:other,tokenOut:token,pool}},1),unitAmount,false,
              {context:{recipient:deployment.contracts.PathQuoter,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}});
              item.status=fixed.status;item.failures=fixed.failures; if(fixed.status===0){item.amountOut=fixed.quote.amountOut.toString();item.plan=fixed.quote.plan;}
            }catch(e){item.error=String(e);}
          }
        }
      } catch(e) { record.error=String(e); }
      finally {record.quoteMs=Math.round(performance.now()-start);record.rpcCalls=rpcCalls.length-before;}
    });
    resolve();
  }));
  await Promise.all([subscribe('light'),subscribe('full')]);await queue;
  return JSON.parse(JSON.stringify({ token, classification, fallback:window.Worker===undefined, stages, rpcCalls, totalMs:Math.round(performance.now()-start) },(_k,v)=>typeof v==='bigint'?v.toString():v));
};`);
  await writeFile(path.join(directory, 'worker-probe.html'), '<!doctype html><title>Worker integration audit</title><script type="module" src="./worker-probe.ts"></script>');
  await writeFile(path.join(directory, 'audit-rpc.ts'), 'export const createPublicReadClient = () => window.auditRpc; export const createPublicReadEndpointClient = createPublicReadClient;');
  await build({ configFile: false, envFile: false, publicDir: false, logLevel: 'error', define: { __DEV_EVENT_LOG__: 'false' },
    plugins: [sourcePlugin()], worker: { plugins: () => [sourcePlugin()] },
    resolve: { alias: [{ find: /^(?:.*\/)?public-read-client$/, replacement: path.join(directory, 'audit-rpc.ts') }] },
    build: { target: 'es2020', outDir: buildDir, emptyOutDir: true, rollupOptions: { input: path.join(directory, 'worker-probe.html') } } });
  const server = createServer(async (req, res) => {
    const file = path.resolve(buildDir, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(buildDir + path.sep)) { res.writeHead(403);res.end();return; }
    try { const data = await readFile(file);res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'text/javascript' });res.end(data); } catch { res.writeHead(404);res.end(); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));let browser;
  try {
    const browserChannel = arg('--browser-channel', 'headless-shell');
    assert(['headless-shell', 'chromium', 'chrome'].includes(browserChannel), 'Invalid browser channel');
    browser = await chromium.launch({ headless: true, ...(browserChannel === 'headless-shell' ? {} : { channel: browserChannel }) });
    const page = await browser.newPage();
    const poolApiDelayMs = Number(arg('--pool-api-delay', 0));
    assert(Number.isInteger(poolApiDelayMs) && poolApiDelayMs >= 0 && poolApiDelayMs <= 10000, 'Invalid API fault delay');
    if (poolApiDelayMs) await page.route('https://api.muskswap.club/pools/quote?*', async (route) => {
      await delay(poolApiDelayMs);await route.continue().catch(() => undefined);
    });
    const errors = [], requests = [], workers = [], requestRecords = new Map();
    page.on('pageerror', (e) => errors.push(e.message));page.on('worker', (w) => workers.push(w.url()));
    page.on('request', (r) => {
      const url = new URL(r.url());if (url.hostname === '127.0.0.1') return;
      const record = { host: url.host, path: url.pathname, method: r.method() };requestRecords.set(r, record);
      if (url.host === rpcAddress.host && r.method() === 'POST') {
        try { record.rpcId = JSON.parse(r.postData() ?? '{}').id; } catch { /* Optional diagnostic ID. */ }
      }
      if (/^\/v[12]\/chains\/\d+\/v4\/(?:pools|candidates)$/.test(url.pathname) && r.method() === 'POST') {
        try {
          const body = JSON.parse(r.postData() ?? '{}');
          record.directoryQuery = { tokenIn: addr(body.tokenIn), tokenOut: addr(body.tokenOut), tokens: Array.isArray(body.tokens) ? body.tokens.map(addr).filter(Boolean) : [],
            counterpartTokens: Array.isArray(body.counterpartTokens) ? body.counterpartTokens.map(addr).filter(Boolean) : null,
            paginated: url.searchParams.has('cursor') };
        } catch { record.directoryQuery = { invalid: true }; }
      }
      requests.push(record);
    });
    page.on('response', (response) => { const record = requestRecords.get(response.request());if (record)record.status = response.status(); });
    page.on('requestfinished', (r) => {
 const record = requestRecords.get(r);if (record) {
      const t = r.timing();record.ms = Math.round(t.responseEnd);
      record.timing = { startTime: t.startTime, dns: Math.max(0, t.domainLookupEnd - t.domainLookupStart),
        connect: Math.max(0, t.connectEnd - t.connectStart), tls: t.secureConnectionStart < 0 ? 0 : Math.max(0, t.connectEnd - t.secureConnectionStart),
        wait: Math.max(0, t.responseStart - t.requestStart), download: Math.max(0, t.responseEnd - t.responseStart) };
    }
});
    page.on('requestfailed', (r) => { const record = requestRecords.get(r);if (record)record.error = r.failure()?.errorText; });
    if (process.argv.includes('--fallback')) await page.addInitScript(() => {
      window.Worker = undefined;delete AbortSignal.prototype.throwIfAborted;delete AbortSignal.timeout;delete AbortSignal.any;
    });
    await page.goto('http://127.0.0.1:' + server.address().port + '/.tmp/pool-source-audit/worker-probe.html');
    await page.waitForFunction(() => !!window.runAudit);
    if (process.argv.includes('--local-candidates')) await page.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const open = globalThis.indexedDB.open('w.swapCache.v2', 4);
        open.onupgradeneeded = () => {
          for (const name of ['routefi', 'v2-child', 'unified-routes-v1', 'unified-rates-v1', 'unified-simulator-evidence-v1', 'swap-aggregator-routes-v1'])
            open.result.createObjectStore(name, { keyPath: 'id' });
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result, tx = db.transaction('routefi', 'readwrite');
          tx.objectStore('routefi').put({ id: 'audit-old-store', value: 'preserve' });
          tx.oncomplete = () => { db.close();resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    });
    const result = await page.evaluate((args) => globalThis.runAudit(args), { token, inputToken, inputDecimals, block, rpcUrl, candidateRuntime: candidateArtifact?.runtime, proxyChain: Number(arg('--proxy-chain', 0)), configuredProfile: process.argv.includes('--configured-profile'), quote3Only: process.argv.includes('--quote3-only'), sourceTimeout: Number(arg('--source-timeout', 5000)), quote: process.argv.includes('--quote'), market: process.argv.includes('--market'), flow: process.argv.includes('--flow'), warmup: process.argv.includes('--warmup'), takeover: process.argv.includes('--takeover'), diagnose: process.argv.includes('--diagnose'), comparePools: process.argv.includes('--compare-pools'), localCandidates: process.argv.includes('--local-candidates'), fastRoutes: process.argv.includes('--fast-routes') });
    if (process.argv.includes('--measure-gas')) {
      // Replay after the timed product flow. These diagnostic requests are not quote RPCs.
      const calls = await page.evaluate(() => window.auditGasCalls);
      const { default: solc } = await import('solc');
      const content = await readFile(new URL('../../ca/swap/robinhood/test/ReadGasProbe.sol', import.meta.url), 'utf8');
      const compiled = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources: { 'Probe.sol': { content } }, settings: {
        optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.deployedBytecode.object'] } },
      } })));
      assert(!compiled.errors?.some((e) => e.severity === 'error'), 'Gas probe compilation failed');
      const probe = compiled.contracts['Probe.sol'].ReadGasProbe, probeAddress = '0x000000000000000000000000000000000007a500';
      result.gasMeasurements = [];
      for (const call of calls) {
        const [tx, callBlock, state = {}] = call.params;
        if (tx.value !== '0x0') continue;
        const response = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: call.rpcId, method: 'eth_call', params: [{ to: probeAddress, gas: toHex(50_000_000),
            data: encodeFunctionData({ abi: probe.abi, functionName: 'measure', args: [tx.to, tx.data, BigInt(tx.gas)] }) }, callBlock,
            { ...state, [probeAddress]: { code: '0x' + probe.evm.deployedBytecode.object } }] }), signal: AbortSignal.timeout(60000) });
        if (!response.ok) { result.gasMeasurements.push({ rpcId: call.rpcId, operation: call.operation, error: `HTTP ${response.status}` });continue; }
        const body = await response.json();
        const measured = body.result ? decodeFunctionResult({ abi: probe.abi, functionName: 'measure', data: body.result }) : undefined;
        result.gasMeasurements.push({ rpcId: call.rpcId, operation: call.operation, executionGas: measured ? Number(measured[1]) : undefined,
          success: measured?.[0], sameResult: measured?.[2] === call.result, error: body.error });
      }
    }
    if (process.argv.includes('--local-candidates')) result.storage = await page.evaluate(async () => new Promise((resolve, reject) => {
      const open = globalThis.indexedDB.open('w.swapCache.v2');open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction(['routefi', 'swap-aggregator-pool-identities-v1'], 'readonly');
        const preserved = tx.objectStore('routefi').get('audit-old-store'), pools = tx.objectStore('swap-aggregator-pool-identities-v1').getAll();
        tx.oncomplete = () => {
          resolve({ version: db.version, preserved: preserved.result?.value === 'preserve', count: pools.result.length,
          staticOnly: pools.result.every((r) => Object.keys(r).every((k) => ['id', 'scopePair', 'chainId', 'lastUsedAt', 'pool'].includes(k)) &&
            Object.keys(r.pool).every((k) => ['protocol', 'source', 'pool', 'reader', 'sourceIndex', 'key'].includes(k))) });db.close();
        };
        tx.onerror = () => reject(tx.error);
      };
    }));
    const report = { checkedAt: new Date().toISOString(), sourceRef: sourceRef || 'working-tree', candidateSourceHash: candidateArtifact?.sourceHash, block, rpcUrl, browserChannel, poolApiDelayMs, ...result, workers, requests, errors };
    const filename = arg('--report', process.argv.includes('--fallback') ? 'worker-fallback.json' : 'worker-live.json');
    assert(/^[\w.-]+\.json$/.test(filename), 'Invalid report filename');
    await writeFile(new URL(filename, root), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ ...report, candidateResults: undefined, sourceEvents: undefined, classification: undefined, prices: undefined, stages: report.stages.map((s) => ({ ...s, identityIds: undefined, updates: undefined, poolDetails: undefined, poolComparisons: undefined, plan: undefined })), rpcCalls: report.rpcCalls.map((call) => ({ ...call, jobs: undefined, routeDetails: undefined })), requests: undefined }));
    assert(!errors.length, 'Browser runtime errors');
    if (process.argv.includes('--quote3-only')) {
      assert(report.stages.every((s) => s.pools === 0 && s.pairs.length > 0), 'Quote3 did not emit currency hints');
      assert.equal(requests.filter((r) => r.path === '/pools/quote3').length, 1, 'Quote3 light/full/cache requested more than once');
      assert(!report.rpcCalls.length, 'Source collection must not issue RPCs');
    } else if (process.argv.includes('--configured-profile')) assert(report.stages.some((s) => s.type === 'full' && s.pools > 0 && s.sources.every((p) => p.status !== 'pending')), 'Configured sources did not settle with any pools');
    else if (process.argv.includes('--proxy-chain')) assert(report.stages[1].sources.find((s) => s.source === 'subgraph')?.status === 'ready' && report.stages[1].protocols.every((p) => p.count > 0 && p.withDepth > 0), 'Missing subgraph protocol/depth');
    if (process.argv.includes('--quote') || process.argv.includes('--flow')) {
      const required = report.stages.filter((s) => process.argv.includes('--flow') ? s.type !== 'seed' : s.type === 'full');
      assert(required.length && required.every((s) => !s.error && BigInt(s.amountOut ?? 0) > 0n), 'Final quote failed');
    }
    if (process.argv.includes('--fast-routes'))assert(report.stages.some((s) => s.quoteStatus === 0 && s.exactOutputStatus === 0), 'Fast pool graph EI/EO did not succeed');
    if (process.argv.includes('--warmup'))assert(BigInt(report.stages.find((s) => s.type === 'seed')?.rate?.amountOutUnits ?? 0) > 0n, 'Seed rate missing');
    if (process.argv.includes('--takeover'))assert(!report.rpcCalls.some((r) => r.phase === 'seed' && r.operation.startsWith('quoteRoutes')), 'Seed quote was not skipped');
    if (process.argv.includes('--local-candidates')) {
      assert(report.storage.version === 5 && report.storage.preserved && report.storage.count > 0 && report.storage.staticOnly, 'Pool cache upgrade/persistence failed');
      assert(report.stages.every((s) => !s.error && s.status === 0 && s.eo?.status === 0), 'Local EI/EO quote failed');
      assert(report.stages[0].candidateRpc === 1, 'Cold candidate discovery exceeded one RPC');
      assert(report.stages[1].candidateRpc === 0, 'Fresh candidate state was not reused');
      assert(report.stages[2].candidateRpc === 1, 'Persistent identity reuse must still refresh state');
      for (const s of report.stages.slice(1))assert.deepEqual(s.identityIds, report.stages[0].identityIds, 'Candidate inventory changed');
      assert(!requests.some((r) => r.host !== rpcAddress.host), 'Unexpected third-party request');
    } else assert(process.argv.includes('--fallback') || workers.length === 1, 'Expected one real browser Worker');
  } finally { await browser?.close();await new Promise((resolve) => server.close(resolve)); }
}
async function goPlusProbe() {
  await mkdir(root, { recursive: true });
  const report = { checkedAt: new Date().toISOString(), scope: 'independent public HTTP; no risk module, credentials or RPC', samples: [] };
  const reference = await readFile(new URL('live.json', root), 'utf8').then(JSON.parse).catch(() => null);
  const cases = [...samples, ['CONVIK', '0xfb40d181d64247ece9f5815360609964ff988275', '0xdc35d8e765e2ebea29f491c79fac81bb3cf44fcb']];
  for (const [name, token, expected] of cases) {
    const start = performance.now();
    try {
      const response = await fetch(`https://api.gopluslabs.io/api/v1/token_security/4663?contract_addresses=${token}`, {
        headers: { accept: 'application/json', origin: 'http://127.0.0.1:5179' }, signal: AbortSignal.timeout(20000) });
      const raw = await response.text();await writeFile(new URL(`${name}-goplus.txt`, root), raw);
      assert(response.ok, `HTTP_${response.status}`);
      const body = JSON.parse(raw), rows = goPlusPools(body, token);
      const known = reference?.samples.find((s) => s.token === token)?.pools ?? [];
      const matches = rows.map((p) => {
        const identity = (p.pair ?? '').toLowerCase(), manager = (p.pool_manager ?? '').toLowerCase();
        const matched = known.find((q) => q.id === identity && (!manager || q.manager === manager));
        return { pair: identity, protocol: p.liquidity_type, validIdentity: !!(addr(identity) || poolId(identity)),
          ...(p.liquidity_type === 'UniV4' ? { validManager: !!addr(manager) } : {}),
          referenceMatched: !!matched, referenceContainsToken: matched?.tokens.includes(token),
          ...(matched?.poolKey ? { referenceFee: matched.poolKey.fee, reportedFee: p.pool_fee,
            feeRatioMatches: p.pool_fee == null || matched.poolKey.fee === 0x800000 ? null : parseUnits(p.pool_fee, 6) === BigInt(matched.poolKey.fee),
            feeComparison: p.pool_fee == null ? 'missing' : matched.poolKey.fee === 0x800000 ? 'dynamic-poolkey-flag-not-rate' : 'static-rate' } : {}),
          missingFields: ['token0', 'token1', 'currency0', 'currency1', 'tickSpacing', 'hooks'].filter((k) => p[k] === undefined) };
      });
      const row = { name, token, status: response.status, code: body.code, ms: Math.round(performance.now() - start), bytes: Buffer.byteLength(raw),
        allowOrigin: response.headers.get('access-control-allow-origin'), count: rows.length,
        protocolCounts: Object.fromEntries([...new Set(rows.map((p) => p.liquidity_type))].map((k) => [k, rows.filter((p) => p.liquidity_type === k).length])),
        fields: [...new Set(rows.flatMap(Object.keys))], referenceCollectedAt: reference?.startedAt,
        ...(expected ? { expected, expectedListed: rows.some((p) => p.pair?.toLowerCase() === expected) } : {}), rows, matches };
      report.samples.push(row);
      console.log(JSON.stringify({ ...row, rows: undefined, matches: undefined, matched: matches.filter((m) => m.referenceMatched).length }));
    } catch (error) { report.samples.push({ name, token, error: error.message });console.log(JSON.stringify({ name, error: error.message })); }
    await writeFile(new URL('goplus-live.json', root), JSON.stringify(report, null, 2) + '\n');
    await delay(Math.max(0, 2100 - (performance.now() - start)));
  }
  try {
    const token = samples[0][1], response = await fetch(`https://api.dexscreener.com/token-pairs/v1/robinhood/${token}`, { signal: AbortSignal.timeout(20000) });
    assert(response.ok, `HTTP_${response.status}`);
    const rows = await response.json();assert(Array.isArray(rows));
    await writeFile(new URL('BACKED-dexscreener-goplus-comparison.txt', root), JSON.stringify(rows));
    const goIds = new Set(report.samples[0].rows?.map((p) => p.pair.toLowerCase()));
    report.currentDexScreenerComparison = { checkedAt: new Date().toISOString(), pools: rows.map((p) => ({ id: p.pairAddress, labels: p.labels,
      token0: p.baseToken?.address, token1: p.quoteToken?.address, liquidityUsd: p.liquidity?.usd,
      alsoInGoPlus: goIds.has(p.pairAddress?.toLowerCase()) })) };
    console.log(JSON.stringify(report.currentDexScreenerComparison));
  } catch (error) { report.comparisonError = error.message; }
  await writeFile(new URL('goplus-live.json', root), JSON.stringify(report, null, 2) + '\n');
}
function protocol(label, id) {
  const text = String(label).toLowerCase();
  if (/v4/.test(text)) return 'v4';
  if (/v3/.test(text)) return 'v3';
  if (/v2/.test(text)) return 'v2';
  return poolId(id) ? 'singleton-unknown' : 'unknown';
}
function unwrap(source, raw, token) {
  const b = source === 'directory' ? precisionJson(raw) : JSON.parse(raw);
  if (source === 'dexscreener') { assert(Array.isArray(b)); return { body: b, rows: b, pagination: 'not-advertised' }; }
  if (source === 'geckoterminal') { assert(Array.isArray(b.data)); return { body: b, rows: b.data, pagination: b.links?.next ? 'more' : 'page-1-only' }; }
  if (source === 'dexpaprika') { assert(Array.isArray(b.results)); return { body: b, rows: b.results, pagination: b.has_next_page ? 'more' : 'finished', nextCursor: b.next_cursor }; }
  assert.equal(b.schemaVersion, '4'); assert.equal(b.chainId, '4663'); assert.equal(b.status, 'READY');
  assert.equal(b.coverageStatus, 'COMPLETE'); assert.deepEqual(b.tokens.map((x) => x.toLowerCase()), [token]);
  assert(Array.isArray(b.pools));
  return { body: b, rows: b.pools, pagination: b.nextCursor === null ? 'finished' : 'more', nextCursor: b.nextCursor };
}
function normalize(source, r, token) {
  let id, a, b, dex, label, liquidity, m, key;
  if (source === 'dexscreener') {
    assert.equal(r.chainId, 'robinhood');
    id = r.pairAddress; a = r.baseToken?.address; b = r.quoteToken?.address;
    dex = r.dexId; label = r.labels?.join(',') ?? ''; liquidity = usd(r.liquidity?.usd);
  } else if (source === 'geckoterminal') {
    const rel = r.relationships; id = r.attributes?.address;
    const relation = (name) => { const v = rel?.[name]?.data?.id; assert(v?.startsWith('robinhood_')); return v.slice('robinhood_'.length); };
    a = relation('base_token'); b = relation('quote_token');
    dex = rel?.dex?.data?.id; label = dex; liquidity = usd(r.attributes?.reserve_in_usd);
  } else if (source === 'dexpaprika') {
    assert.equal(r.chain, 'robinhood'); assert.equal(r.tokens?.length, 2);
    id = r.id; a = r.tokens[0]?.id; b = r.tokens[1]?.id;
    dex = r.dex_id; label = dex; liquidity = usd(r.liquidity_usd);
  } else {
    id = r.poolId; a = r.currency0; b = r.currency1; dex = 'uniswap-v4'; label = 'v4'; liquidity = null;
    m = addr(r.poolManager); assert(m); assert(addr(a) < addr(b));
    key = { currency0: addr(a), currency1: addr(b), fee: Number(r.fee), tickSpacing: Number(r.tickSpacing), hooks: addr(r.hooks) };
    assert(key.hooks); assert(Number.isInteger(key.fee)); assert(Number.isInteger(key.tickSpacing));
    const hash = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
    assert.equal(hash, poolId(id), 'PoolKey hash mismatch');
  }
  const token0 = addr(a), token1 = addr(b), identity = addr(id) ?? poolId(id);
  assert(token0 && token1 && token0 !== token1 && identity);
  assert(token0 === token || token1 === token, 'unrelated pair');
  const p = protocol(label, identity);
  // Explicit current-chain mapping only; a third-party record does not supply Manager.
  if (!m && p === 'v4' && /uniswap/i.test(dex)) m = manager;
  const canonical = addr(identity) ? `4663:address:${identity}` : m ? `4663:${m}:${identity}` : `4663:unresolved:${source}:${dex}:${identity}`;
  return { canonical, protocol: p, id: identity, tokens: [token0, token1].sort(), dex, manager: m ?? null,
    managerSource: source === 'directory' ? 'response' : m ? 'existing-chain-config' : null,
    poolKey: key ?? null, source, liquidityUsd: liquidity };
}
function decode(source, raw, token) {
  const { body, rows, pagination, nextCursor } = unwrap(source, raw, token);
  const pools = [], rejected = [];
  rows.forEach((r, index) => { try { pools.push(normalize(source, r, token)); } catch (e) { rejected.push({ index, reason: e.message }); } });
  return { count: rows.length, valid: pools.length, rejected, pagination, nextCursorPresent: !!nextCursor,
    protocols: Object.fromEntries([...new Set(pools.map((p) => p.protocol))].map((k) => [k, pools.filter((p) => p.protocol === k).length])),
    liquidityCount: pools.filter((p) => p.liquidityUsd !== null).length, completeKeyCount: pools.filter((p) => p.poolKey).length,
    fields: rows[0] ? Object.keys(rows[0]) : [], attributeFields: rows[0]?.attributes ? Object.keys(rows[0].attributes) : [],
    responseKeys: Array.isArray(body) ? ['array'] : Object.keys(body), pools };
}
function merge(reads) {
  const map = new Map(), conflicts = [];
  for (const read of reads) for (const p of read.pools ?? []) {
    const old = map.get(p.canonical);
    if (!old) { map.set(p.canonical, { ...p, sources: [p.source], observations: [{ source: p.source, liquidityUsd: p.liquidityUsd }] }); continue; }
    if (old.tokens.join() !== p.tokens.join() || old.poolKey && p.poolKey && JSON.stringify(old.poolKey) !== JSON.stringify(p.poolKey)) {
      conflicts.push({ canonical: p.canonical, source: p.source }); continue;
    }
    if (!old.sources.includes(p.source)) old.sources.push(p.source);
    old.observations.push({ source: p.source, liquidityUsd: p.liquidityUsd });
    old.poolKey ??= p.poolKey;
  }
  return { pools: [...map.values()], conflicts };
}
async function isolate(source, task, timeoutMs) {
  const controller = new AbortController(); let timer;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => task(controller.signal)),
      new Promise((_, reject) => { timer = setTimeout(() => { controller.abort();reject(new Error('TIMEOUT')); }, timeoutMs); }),
    ]);
    return { source, status: 'ok', ...result };
  } catch (e) { return { source, status: 'error', error: e.message, pools: [] }; } finally { clearTimeout(timer); }
}
async function collect(tasks, timeoutMs) {
  // Catch synchronous exceptions, fetch/JSON/shape failures, and sources that never settle.
  const settled = await Promise.allSettled(sources.map((source) => isolate(source, tasks[source], timeoutMs)));
  const results = settled.map((r, i) => r.status === 'fulfilled' ? r.value : { source: sources[i], status: 'error', error: 'UNEXPECTED', pools: [] });
  const combined = merge(results);
  return { results, ...combined, degraded: results.some((r) => r.status !== 'ok') };
}
async function live() {
  await mkdir(root, { recursive: true });
  const endpoint = legacyDirectoryEndpoint();
  const report = { startedAt: new Date().toISOString(), scope: 'one page per source/token; no liquidity filtering or RPC', samples: [] };
  for (const [name, token] of samples) {
    const urls = {
      dexscreener: `https://api.dexscreener.com/token-pairs/v1/robinhood/${token}`,
      geckoterminal: `https://api.geckoterminal.com/api/v2/networks/robinhood/tokens/${token}/pools?page=1`,
      dexpaprika: `https://api.dexpaprika.com/networks/robinhood/pools/search?token_address=${token}&limit=100`,
      directory: `${endpoint}?pageSize=1000`,
    };
    const tasks = Object.fromEntries(sources.map((source) => [source, async (signal) => {
      const start = performance.now();
      const response = await fetch(urls[source], { signal, headers: { accept: 'application/json', origin: 'http://localhost:5173',
        ...(source === 'directory' ? { 'content-type': 'application/json', 'ngrok-skip-browser-warning': 'true' } : {}) },
        ...(source === 'directory' ? { method: 'POST', body: JSON.stringify({ tokens: [token] }) } : {}) });
      const raw = await response.text();
      await writeFile(new URL(`${name}-${source}.txt`, root), raw);
      const metadata = { httpStatus: response.status, ms: Math.round(performance.now() - start), bytes: Buffer.byteLength(raw),
        allowOrigin: response.headers.get('access-control-allow-origin'), retryAfter: response.headers.get('retry-after') };
      if (!response.ok) return { ...metadata, status: 'error', error: `HTTP_${response.status}`, pools: [] };
      return { ...metadata, ...decode(source, raw, token) };
    }]));
    const started = performance.now(), result = await collect(tasks, 25_000);
    const row = { name, token, ms: Math.round(performance.now() - started), ...result };
    report.samples.push(row);
    await writeFile(new URL('live.json', root), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ name, ms: row.ms, sources: row.results.map((r) => ({ ...r, pools: undefined })), merged: row.pools.length, conflicts: row.conflicts.length }));
  }
  report.finishedAt = new Date().toISOString();
  await writeFile(new URL('live.json', root), JSON.stringify(report, null, 2) + '\n');
}
async function faults() {
  const live = JSON.parse(await readFile(new URL('live.json', root), 'utf8'));
  const sample = live.samples[0], token = sample.token;
  const healthy = {};
  for (const s of sources) {
    const raw = await readFile(new URL(`${sample.name}-${s}.txt`, root), 'utf8');
    assert.equal(sample.results.find((r) => r.source === s).status, 'ok', `need successful fixture: ${s}`);
    healthy[s] = raw;
  }
  const cases = [];
  for (const source of sources) for (const fault of ['reject', 'http500', 'http429', 'invalidJSON', 'neverSettles']) {
    const tasks = Object.fromEntries(sources.map((s) => [s, async () => {
      await delay(5);
      if (s === source) {
        if (fault === 'neverSettles') return new Promise(() => {});
        if (fault === 'invalidJSON') return decode(s, '<html>unavailable</html>', token);
        throw new Error(fault === 'http429' ? 'HTTP_429' : fault === 'http500' ? 'HTTP_500' : 'NETWORK');
      }
      return decode(s, healthy[s], token);
    }]));
    const started = performance.now(), result = await collect(tasks, 60);
    const expected = merge(sources.filter((s) => s !== source).map((s) => decode(s, healthy[s], token)));
    assert.deepEqual(result.pools.map((p) => p.canonical).sort(), expected.pools.map((p) => p.canonical).sort());
    assert.equal(result.results.filter((r) => r.status === 'ok').length, 3);
    assert(result.degraded); assert(result.pools.length > 0);
    cases.push({ source, fault, passed: true, remainingPools: result.pools.length, ms: Math.round(performance.now() - started) });
  }
  const emptyTasks = Object.fromEntries(sources.map((s) => [s, async () => ({ pools: [], count: 0 })]));
  const empty = await collect(emptyTasks, 60); assert.equal(empty.degraded, false); assert.equal(empty.pools.length, 0);
  cases.push({ fault: 'all-valid-empty', passed: true });
  const errors = await collect(Object.fromEntries(sources.map((s) => [s, () => { throw new Error('NETWORK'); }])), 60);
  assert.equal(errors.pools.length, 0); assert(errors.degraded); cases.push({ fault: 'all-errors-distinct-from-empty', passed: true });
  const rows = JSON.parse(healthy.dexscreener); rows.push({ pairAddress: 'invalid' });
  const invalid = decode('dexscreener', JSON.stringify(rows), token); assert.equal(invalid.rejected.length, 1); assert.equal(invalid.valid, rows.length - 1);
  cases.push({ fault: 'one-malformed-row', passed: true, remainingPools: invalid.valid });
  const recovered = await collect(Object.fromEntries(sources.map((s) => [s, () => decode(s, healthy[s], token)])), 60);
  assert.equal(recovered.degraded, false); cases.push({ fault: 'same-worker-next-request-recovers', passed: true, remainingPools: recovered.pools.length });
  return { runtime: 'Node worker_threads; not browser/CORS validation', cases, passed: cases.length };
}
async function browserProbe(requestsOverride = null, reportName = 'browser.json') {
  await mkdir(root, { recursive: true });
  const { chromium } = await import('@playwright/test');
  const { createServer } = await import('node:http');
  const endpoint = requestsOverride ? undefined : legacyDirectoryEndpoint();
  const token = samples[0][1];
  const requests = requestsOverride ?? [
    { source: 'dexscreener', url: `https://api.dexscreener.com/token-pairs/v1/robinhood/${token}` },
    { source: 'geckoterminal', url: `https://api.geckoterminal.com/api/v2/networks/robinhood/tokens/${token}/pools?page=1` },
    { source: 'dexpaprika', url: `https://api.dexpaprika.com/networks/robinhood/pools/search?token_address=${token}&limit=100` },
    { source: 'directory', url: `${endpoint}?pageSize=1000`, options: { method: 'POST', headers: { 'content-type': 'application/json', 'ngrok-skip-browser-warning': 'true' }, body: JSON.stringify({ tokens: [token] }) } },
  ];
  // Serve an isolated empty page; do not start or alter the user's frontend service.
  const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' });res.end('<!doctype html><title>Pool source worker audit</title>'); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage(), errors = [];
    page.on('console', (message) => { if (message.type() === 'error')errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const result = await page.evaluate(async ({ requests }) => {
      const workerBody = () => {
        self.onmessage = async ({ data }) => {
          const results = await Promise.allSettled(data.items.map(async (item) => {
            const controller = new AbortController(), start = performance.now();let timer;
            try {
              const task = async () => {
                if (item.fault === 'neverSettles') return new Promise(() => {});
                if (item.fault === 'reject') throw new Error('NETWORK');
                if (item.fault === 'http429') throw new Error('HTTP_429');
                if (item.fault === 'http500') throw new Error('HTTP_500');
                if (item.fault === 'invalidJSON') return JSON.parse('<html>unavailable</html>');
                if (item.fixture) return { count: 1 };
                const response = await fetch(item.url, { ...item.options, signal: controller.signal, credentials: 'omit' });
                if (!response.ok) throw new Error(`HTTP_${response.status}`);
                const body = await response.json();
                if (item.source === 'goplus') {
                  if (body.code !== 1) throw new Error(`GOPLUS_CODE_${body.code}`);
                  const token = new URL(item.url).searchParams.get('contract_addresses').toLowerCase();
                  const record = Object.entries(body.result ?? {}).find(([key]) => key.toLowerCase() === token)?.[1];
                  if (!record || !Array.isArray(record.dex)) throw new Error('MISSING_DEX_DATA');
                  const rows = record.dex.filter((p) => ['UniV2', 'UniV3'].includes(p.liquidity_type));
                  return { count: rows.length, rawCount: record.dex.length, httpStatus: response.status, code: body.code,
                    fields: [...new Set(rows.flatMap(Object.keys))],
                    protocolCounts: Object.fromEntries([...new Set(rows.map((p) => p.liquidity_type))].map((k) => [k, rows.filter((p) => p.liquidity_type === k).length])) };
                }

                const rows = Array.isArray(body) ? body : body.data ?? body.results ?? body.pools ?? body.v4Pools;
                if (!Array.isArray(rows)) throw new Error('INVALID_SHAPE');
                return { count: rows.length, httpStatus: response.status,
                  ...(item.source.startsWith('rhpools') ? { chainId: body.chain_id, poolCount: body.pool_count,
                    nextOffset: body.next_offset, protocolCounts: Object.fromEntries([...new Set(rows.map((p) => p.protocol))].map((protocol) => [protocol, rows.filter((p) => p.protocol === protocol).length])),
                    v4Keys: rows.filter((p) => p.protocol === 'v4' && p.pool_key && p.manager_address).length,
                    available: rows.filter((p) => p.liquidity?.status === 'available').length,
                    firstFields: rows[0] ? Object.keys(rows[0]) : [], coverage: body.coverage } : {}) };
              };
              const value = await Promise.race([task(), new Promise((_, reject) => { timer = setTimeout(() => { controller.abort();reject(new Error('TIMEOUT')); }, data.timeoutMs); })]);
              return { source: item.source, status: 'ok', ...value, ms: Math.round(performance.now() - start) };
            } catch (e) { return { source: item.source, status: 'error', error: e.message, ms: Math.round(performance.now() - start) }; } finally { clearTimeout(timer); }
          }));
          self.postMessage({ id: data.id, results: results.map((r) => r.status === 'fulfilled' ? r.value : { status: 'error', error: 'UNEXPECTED' }) });
        };
      };
      const url = URL.createObjectURL(new Blob([`(${workerBody.toString()})()`], { type: 'text/javascript' })), worker = new Worker(url);
      let sequence = 0;
      const run = (items, timeoutMs) => new Promise((resolve, reject) => {
        const id = ++sequence, watchdog = setTimeout(() => reject(new Error('WORKER_NO_REPLY')), timeoutMs + 5000);
        const listener = ({ data }) => { if (data.id !== id) return;clearTimeout(watchdog);worker.removeEventListener('message', listener);resolve(data.results); };
        worker.addEventListener('message', listener);worker.postMessage({ id, items, timeoutMs });
      });
      try {
        const live = await run(requests, 15000), cases = [];
        for (const r of requests) for (const fault of ['reject', 'http429', 'http500', 'invalidJSON', 'neverSettles']) {
          const result = await run(requests.map((x) => ({ source: x.source, fixture: true, ...(x.source === r.source ? { fault } : {}) })), 80);
          const passed = result.filter((x) => x.status === 'ok').length === requests.length - 1 && result.find((x) => x.source === r.source).status === 'error';
          if (!passed) throw new Error(`Isolation failed: ${r.source}/${fault}`);
          cases.push({ source: r.source, fault, passed });
        }
        const recovery = await run(requests.map((x) => ({ source: x.source, fixture: true })), 80);
        if (recovery.some((r) => r.status !== 'ok')) throw new Error('Worker did not recover');
        return { runtime: 'headless Chromium dedicated Web Worker', origin: location.origin, live, cases, recoveryPassed: true };
      } finally { worker.terminate();URL.revokeObjectURL(url); }
    }, { requests });
    if (reportName === 'browser-user-apis.json') {
      const cdp = await page.context().newCDPSession(page), ids = new Set(), diagnostics = [];
      await cdp.send('Network.enable');
      cdp.on('Network.requestWillBeSent', (event) => {
        if (event.request.url.startsWith('https://pancakeswap.finance/api/pools/candidates'))ids.add(event.requestId);
      });
      cdp.on('Network.loadingFailed', (event) => {
        if (ids.has(event.requestId))diagnostics.push({ errorText: event.errorText, corsErrorStatus: event.corsErrorStatus });
      });
      const pancake = requests.find((item) => item.source === 'pancake-user');
      result.pancakePageFetch = await page.evaluate(async (url) => {
        try { const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(15000) });return { status: response.status }; } catch (error) { return { error: error.message }; }
      }, pancake.url);
      result.corsDiagnostics = diagnostics;
      await cdp.detach();
    }
    result.consoleErrors = errors;
    await writeFile(new URL(reportName, root), JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result));
  } finally { await browser?.close();await new Promise((resolve) => server.close(resolve)); }
}
if (!isMainThread) {
  try { parentPort.postMessage({ ok: true, result: await faults() }); } catch (e) { parentPort.postMessage({ ok: false, error: e.message }); }
} else if (process.argv.includes('--worker')) {
  await workerProbe();
} else if (process.argv.includes('--goplus')) {
  await goPlusProbe();
} else if (process.argv.includes('--browser-goplus')) {
  const optionIndex = process.argv.indexOf('--token');
  const token = optionIndex < 0 ? samples[0][1] : addr(process.argv[optionIndex + 1]);assert(token, 'Invalid token');
  await browserProbe([
    { source: 'goplus', url: `https://api.gopluslabs.io/api/v1/token_security/4663?contract_addresses=${token}` },
    { source: 'dexscreener', url: `https://api.dexscreener.com/token-pairs/v1/robinhood/${token}` },
  ], optionIndex < 0 ? 'browser-goplus.json' : 'browser-goplus-v2v3.json');
} else if (process.argv.includes('--browser-alternatives')) {
  const requests = samples.slice(0, 3).map(([name, token]) => ({ source: `rhpools-${name}`, url: `https://rhpools.lol/api/v1/pools?token=${token}` }));
  await browserProbe(requests, 'browser-alternatives.json');
} else if (process.argv.includes('--browser-candidates')) {
  const reportIndex = process.argv.indexOf('--report'), endpoint = legacyDirectoryEndpoint();
  const report = reportIndex < 0 ? 'browser-candidates.json' : process.argv[reportIndex + 1];assert(/^[\w.-]+\.json$/.test(report));
  await browserProbe([{ source: 'directory', url: endpoint, options: { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tokenIn: '0x5fc5360d0400a0fd4f2af552add042d716f1d168', tokenOut: samples[0][1] }) } }], report);
} else if (process.argv.includes('--browser')) {
  await browserProbe();
} else if (process.argv.includes('--faults')) {
  const result = await new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { kind: 'faults' } });
    worker.once('message', (r) => r.ok ? resolve(r.result) : reject(new Error(r.error)));
    worker.once('error', reject); worker.once('exit', (code) => { if (code)reject(new Error(`worker exit ${code}`)); });
  });
  await writeFile(new URL('faults.json', root), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result));
} else { await live(); }
