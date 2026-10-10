// Helper for diagnose-quotes.mjs, mode=candidate-depth. Never deploys or signs.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import solc from 'solc';
import { encodeFunctionData, decodeFunctionResult, toHex } from 'viem';
import { compilerInput, compilerInputHash, COMPILER, ROOT } from './compile.mjs';
import { chainFixture, loadArtifacts, json } from './validate-chain.mjs';
import { localVM, USER, ZERO } from '../test/vm.mjs';
import { rpc, parallelMap } from '../../../../scripts/lib/robinhood-v4-validation.mjs';

// Compare resume budgets against the same live pool state, overriding only the
// stateless reader code. Caller-supplied jobs are the exact ordered work list.
export async function profileSnapshotPages(spec, output) {
  const artifact=(await loadArtifacts()).CandidatePools, block=await rpc('eth_blockNumber');
  assert.equal(BigInt(await rpc('eth_chainId')),4663n);
  const jobs=spec.jobs.map(j=>({...j,ids:j.ids.map(id=>'0x'+id.slice(2).padStart(64,'0'))}));
  assert.ok(jobs.every(j=>[0,1,2].includes(j.protocol)&&/^0x[\da-f]{40}$/i.test(j.source)&&j.ids.every(id=>/^0x[\da-f]{64}$/i.test(id))));
  const overrides={[USER]:{code:artifact.runtime}};
  const call=async(fn,args,gas)=>decodeFunctionResult({abi:artifact.abi,functionName:fn,
    data:await rpc('eth_call',[{to:USER,data:encodeFunctionData({abi:artifact.abi,functionName:fn,args}),gas:toHex(gas)},block,overrides])});
  const expected=[];
  for(const j of jobs){
    const args=j.protocol===2?[j.source,j.ids]:[j.ids.map(id=>'0x'+id.slice(-40))];
    expected.push(...await call(['readV2Snapshots','readV3Snapshots','readV4Snapshots'][j.protocol],args,30_000_000n));
  }
  const report={chainId:4663,block,sourceHash:artifact.sourceHash,runtimeBytes:artifact.runtimeBytes,
    pools:expected.length,states:[0,1,2,3].map(state=>expected.filter(v=>v.state===state).length),rows:[]};
  for(const limit of spec.gasLimits??[1_000_000,3_000_000,30_000_000]){
    const gas=BigInt(limit),start=Date.now(),values=[],pages=[];let job=0n,index=0n;
    for(;;){
      const page=await call('readSnapshotPage',[jobs,job,index],gas);
      assert.ok(page.values.length||page.done,'No progress');
      assert.ok(pages.length<expected.length+1,'Unbounded cursor loop');
      pages.push({count:page.values.length,nextJob:page.nextJob,nextIndex:page.nextIndex});values.push(...page.values);
      job=page.nextJob;index=page.nextIndex;if(page.done)break;
    }
    assert.deepEqual(values,expected);
    report.rows.push({gasLimit:gas,calls:pages.length,pages,ms:Date.now()-start,matched:true});
  }
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,json(report));
  console.log(json(report));return report;
}

async function compileProbe() {
  const input = await compilerInput();
  input.sources['test/LegacyCandidatePools.sol'] = { content: await fs.readFile(path.join(ROOT, 'test/LegacyCandidatePools.sol'), 'utf8') };
  const file = 'test/CandidateDepthProbe.sol';
  input.sources[file] = { content: await fs.readFile(path.join(ROOT, file), 'utf8') };
  input.settings.outputSelection = { [file]: { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter((e) => e.severity === 'error');
  if (errors.length) throw Error(errors.map((e) => e.formattedMessage).join('\n'));
  const artifacts = Object.fromEntries(Object.entries(output.contracts[file]).map(([name, c]) => [name, {
    name, abi: c.abi, bytecode: `0x${c.evm.bytecode.object}`, runtime: `0x${c.evm.deployedBytecode.object}`,
  }]));
  return { artifacts, sourceHash: compilerInputHash(input) };
}

function pool(protocol, address = ZERO, hooks = ZERO) {
  return { protocol, source: ZERO, reader: ZERO, pool: address, sourceIndex: 0n,
    key: { currency0: ZERO, currency1: USER, fee: 0, tickSpacing: 1, hooks } };
}

async function boundaryChecks(artifacts) {
  const v = await localVM(artifacts);
  const c = await v.deploy('CandidateDepthProbe');
  const results = [];
  for (const [a, b, expected] of [[0n, 0n, 0n], [0n, 100n, 0n], [100n, 0n, 0n], [9n, 16n, 12n]]) {
    const reserves = await v.deploy('CandidateDepthV2Mock', [a, b]);
    const p = pool(0, reserves.address);
    const depth = await v.call(c, 'readDepth', [p]);
    assert.equal(depth, expected);
    assert.equal(await v.call(c, 'eligible', [p, depth]), expected > 0n);
    results.push({ protocol: 'V2', reserves: [a, b], depth, passed: true });
  }
  for (const [protocol, hooks, expected] of [[1, ZERO, false], [2, ZERO, false], [2, USER, true]]) {
    assert.equal(await v.call(c, 'eligible', [pool(protocol, ZERO, hooks), 0n]), expected);
    results.push({ protocol, hooks, depth: 0n, eligible: expected, passed: true });
  }
  return results;
}

export async function diagnoseCandidateDepth(spec, output) {
  const hopLimits = Array.isArray(spec.maxHops) ? spec.maxHops : [spec.maxHops ?? 2];
  assert.ok(hopLimits.length > 0 && hopLimits.every((n) => Number.isSafeInteger(n) && n > 0), 'maxHops must contain positive integer limits');
  assert.equal(new Set(hopLimits).size, hopLimits.length, 'Duplicate maxHops limits');
  console.log('Compiling isolated candidate-depth probe; production contracts remain unchanged.');
  const compiled = await compileProbe();
  const probe = compiled.artifacts.CandidateDepthProbe;
  const checks = await boundaryChecks(compiled.artifacts);
  const gasLimit = BigInt(spec.gasLimit ?? 50_000_000);
  const f = await chainFixture({ deployed: false, gasLimit });
  const address = f.contracts.CandidatePools.address;
  const c = { address, abi: probe.abi };
  const extra = { [address]: { code: probe.runtime } };
  const report = { chainId: 4663, spec, compiler: COMPILER, probeSourceHash: compiled.sourceHash,
    productionSourceHash: f.artifacts.CandidatePools.sourceHash, probeRuntimeBytes: (probe.runtime.length - 2) / 2,
    note: 'One eth_call contains candidate discovery plus on-chain depth reads and zero-depth eligibility flags. Real pool state unchanged; code overrides only. No swap quote, production ABI migration, signing or deployment. Graph re-pruning after filtering is not included.',
    boundaryChecks: checks, results: [] };
  await fs.mkdir(path.dirname(output), { recursive: true });
  const save = () => fs.writeFile(output, json(report));
  const errorInfo = (e) => ({ message: e.message, data: e.data });
  async function measure(contract, fn, request, overrides) {
    const start = Date.now();
    const result = await f.call(contract, fn, [request], overrides);
    const callMs = Date.now() - start;
    const gas = BigInt(await rpc('eth_estimateGas', [{ from: USER, to: contract.address,
      data: encodeFunctionData({ abi: contract.abi, functionName: fn, args: [request] }), gas: toHex(gasLimit) }, f.block, { ...f.overrides, ...overrides }]));
    return { result, callMs, gas };
  }
  for (const sample of spec.tokens) for (const buy of spec.inputs) {
    await f.refreshSnapshot();
    for (const maxHops of hopLimits) {
      const row = { token: sample.token, group: sample.group, input: buy.token, inputSymbol: buy.symbol, maxHops, block: f.block, blockHash: f.header.hash };
      report.results.push(row);
      try {
        const request = f.discovery(buy.token, sample.token, { intermediates: spec.intermediates, maxHops, configuredHooks: true });
        row.request = request;
        row.baseline = await measure(f.legacyCandidate, 'findCandidates', request, {});
        row.withDepth = await measure(c, 'findCandidatesWithDepth', request, extra);
        const [candidates, depths, states] = row.withDepth.result;
        assert.deepEqual(candidates, row.baseline.result);
        assert.equal(candidates.discoveryComplete, true, 'Discovery must not silently omit failed probes');
        assert.equal(candidates.hasRoute, true, 'Sample must return a connected candidate graph');
        assert.equal(depths.length, candidates.pools.length);
        assert.equal(states.length, candidates.pools.length);
        const independent = await parallelMap(candidates.pools, (p) => f.call(f.contracts.FixedRouteQuoter, 'poolDepth', [p]), 3);
        assert.deepEqual(depths, independent);
        const counts = [0, 1, 2].map((protocol) => ({ protocol,
          candidates: candidates.pools.filter((p) => p.protocol === protocol).length,
          filteredZero: states.filter((s, i) => s === 2 && candidates.pools[i].protocol === protocol).length,
          depthErrors: states.filter((s, i) => s === 3 && candidates.pools[i].protocol === protocol).length }));
        assert.ok(states.every((s) => s === 1 || s === 2), 'Depth read errors must not be called zero liquidity');
        row.summary = { candidates: candidates.pools.length, kept: states.filter((s) => s === 1).length, counts,
          gasDelta: row.withDepth.gas - row.baseline.gas, depthsMatch: true, discoveryMatches: true };
        // Verify the full call at a smaller explicit budget as well as the 50m cap.
        const cappedGas = ((row.withDepth.gas * 12n / 10n + 999_999n) / 1_000_000n) * 1_000_000n;
        row.confirmationGasLimit = cappedGas < gasLimit ? cappedGas : gasLimit;
        await rpc('eth_call', [{ from: USER, to: address,
          data: encodeFunctionData({ abi: c.abi, functionName: 'findCandidatesWithDepth', args: [request] }), gas: toHex(row.confirmationGasLimit) }, f.block, { ...f.overrides, ...extra }]);
        row.passed = true;
        console.log(`${maxHops} hops ${buy.symbol} ${sample.token}: ${row.baseline.gas} -> ${row.withDepth.gas} gas, ${row.summary.candidates} pools, ${row.summary.kept} eligible, PASS`);
      } catch (error) { row.error = errorInfo(error); console.log(`${maxHops} hops ${buy.symbol} ${sample.token}: FAIL ${error.message}`); }
      await save();
    }
  }
  report.passed = report.results.every((r) => r.passed) && report.results.length === spec.tokens.length * spec.inputs.length * hopLimits.length;
  await save();
  if (!report.passed) throw Error(`Candidate-depth benchmark has failures: ${output}`);
  console.log(`Candidate-depth benchmark passed: ${output}`);
  return report;
}

// Compile instrumentation in memory only. Production sources, artifacts and
// deployed contracts are never rewritten by this diagnostic.
async function legacyCompilerInput() {
  const input = await compilerInput();
  input.sources['CandidatePools.sol'] = { content: (await fs.readFile(path.join(ROOT, 'test/LegacyCandidatePools.sol'), 'utf8'))
    .replaceAll('../', './').replace('contract LegacyCandidatePools ', 'contract CandidatePools ') };
  return input;
}

async function compilePhaseProbe() {
  const input=await legacyCompilerInput(),file='CandidatePools.sol';
  let source=input.sources[file].content;
  const replaceOnce=(text,old,next)=>{
    assert.equal(text.split(old).length,2,`Profiling anchor changed: ${old}`);
    return text.replace(old,next);
  };
  const begin=source.indexOf('    function _find('),body=source.indexOf('{',begin);
  assert.ok(begin>=0&&body>begin);
  let depth=1,end=body+1;
  while(depth&&end<source.length){if(source[end]==='{')depth++;else if(source[end]==='}')depth--;end++;}
  assert.equal(depth,0,'Unclosed _find body');
  let profile=source.slice(begin,end);
  // Meter discovery/connectivity without duplicating the large result packing
  // loop (extra live meter variables otherwise exceed the compiler's stack).
  profile=profile.slice(0,profile.indexOf('        T.Pool[] memory kept ='))+'\n    }';
  profile=replaceOnce(profile,'function _find(T.DiscoveryRequest memory r, T.Boundary memory first, T.Boundary memory last)',
    'function profileCandidates(T.DiscoveryRequest memory r, bool skipDepth, bool discoveryOnly)');
  profile=replaceOnce(profile,'private view returns (T.Candidates memory out)',
    'external view returns (PhaseGas memory stats)');
  profile=replaceOnce(profile,'if (r.maxHops == 0)',
    'uint256 started=gasleft(); T.Boundary memory first; T.Boundary memory last;\n        if (r.maxHops == 0)');
  profile=replaceOnce(profile,'Work memory w;','Work memory w; w.skipDepth=skipDepth;');
  profile=replaceOnce(profile,'if (fixedValid && r.tokenIn != r.tokenOut) _discover(r, coins, w, first, last);',
    `if (fixedValid && r.tokenIn != r.tokenOut) {
            uint256 beforeDiscovery=gasleft(); _discover(r, coins, w, first, last);
            stats.discovery=beforeDiscovery-gasleft();
        }
        stats.probe=w.probeGas; stats.singlePool=w.singlePoolGas; stats.batch=w.batchGas; stats.insert=w.insertGas;
        stats.pairs=w.probedPairs; stats.foundPools=w.count;
        stats.failures=w.failed;
        if(discoveryOnly){stats.total=started-gasleft();return stats;}`);
  profile=replaceOnce(profile,'if (fixedValid && r.tokenIn != r.tokenOut) (connected, included) = _connected(r, coins, w, first, last);',
    `if (fixedValid && r.tokenIn != r.tokenOut) {
            uint256 beforeConnected=gasleft(); (connected,included)=_connected(r,coins,w,first,last);
            stats.connected=beforeConnected-gasleft();
        }`);
  profile=profile.slice(0,-1)+'    stats.hasRoute=connected; stats.total=started-gasleft();\n    }';
  source=replaceOnce(source,'struct Work {',`struct Work {
        bool skipDepth;
        uint256 probeGas;
        uint256 singlePoolGas;
        uint256 batchGas;
        uint256 insertGas;
        uint256 probedPairs;`);
  source=replaceOnce(source,'function _probePair(', 'function _probePairUnmetered(');
  source=replaceOnce(source,'function _readAndInsert(', 'function _readAndInsertUnmetered(');
  source=replaceOnce(source,'function _insert(', 'function _insertUnmetered(');
  source=replaceOnce(source,'function _batchRead(address manager,V4Prepared memory p,uint256 count)', 'function _batchReadUnmetered(address manager,V4Prepared memory p,uint256 count)');
  source=replaceOnce(source,'_batchRead(s.manager,p,count)','_batchRead(s.manager,p,count,w)');
  source=replaceOnce(source,'bool depthOK=_batchRead(s.manager,p,hits);','bool depthOK=!w.skipDepth&&_batchRead(s.manager,p,hits,w);');
  source=replaceOnce(source,'uint256 begin=w.count;', '++w.probedPairs; uint256 begin=w.count;');
  const extra=`
    struct PhaseGas {
        uint256 total; uint256 discovery; uint256 probe; uint256 singlePool; uint256 batch;
        uint256 insert; uint256 connected; uint256 pairs;
        uint256 foundPools; uint256 failures; bool hasRoute;
    }
    function _probePair(T.DiscoveryRequest memory r, Work memory w,address a,address b) private view {
        w.probeGas+=gasleft(); _probePairUnmetered(r,w,a,b); w.probeGas-=gasleft();
    }
    function _readAndInsert(Work memory w,T.Pool memory p,bool fixedPool) private view {
        if(w.skipDepth){_insert(w,p,0,3,fixedPool);return;}
        w.singlePoolGas+=gasleft(); _readAndInsertUnmetered(w,p,fixedPool); w.singlePoolGas-=gasleft();
    }
    function _insert(Work memory w,T.Pool memory p,uint256 depth,uint8 state,bool fixedPool) private view {
        w.insertGas+=gasleft(); _insertUnmetered(w,p,depth,state,fixedPool); w.insertGas-=gasleft();
    }
    function _batchRead(address manager,V4Prepared memory p,uint256 count,Work memory w) private view returns(bool ok){
        w.batchGas+=gasleft();ok=_batchReadUnmetered(manager,p,count);w.batchGas-=gasleft();
    }
${profile}
`;
  const close=source.lastIndexOf('}');
  input.sources[file].content=source.slice(0,close)+extra+source.slice(close);
  input.settings.outputSelection={[file]:{'CandidatePools':['abi','evm.deployedBytecode.object']}};
  const result=JSON.parse(solc.compile(JSON.stringify(input)));
  const errors=(result.errors??[]).filter(e=>e.severity==='error');
  if(errors.length)throw Error(errors.map(e=>e.formattedMessage).join('\n'));
  const c=result.contracts[file].CandidatePools;
  return {abi:c.abi,runtime:'0x'+c.evm.deployedBytecode.object,sourceHash:compilerInputHash(input),optimizer:input.settings.optimizer};
}

async function compileWithoutDepth(discoveryOnly=false) {
  const input=await legacyCompilerInput(),file='CandidatePools.sol';
  let source=input.sources[file].content;
  const begin=source.indexOf('    function _readAndInsert('),body=source.indexOf('{',begin);
  assert.ok(begin>=0&&body>begin);
  let depth=1,end=body+1;
  while(depth&&end<source.length){if(source[end]==='{')depth++;else if(source[end]==='}')depth--;end++;}
  assert.equal(depth,0);
  source=source.slice(0,body)+'{ _insert(w,p,0,3,fixedPool); }'+source.slice(end);
  assert.equal(source.split('bool depthOK=_batchRead(s.manager,p,hits);').length,2);
  source=source.replace('bool depthOK=_batchRead(s.manager,p,hits);','bool depthOK=false;');
  if(discoveryOnly){
    const marker='        bool[] memory included;';
    assert.equal(source.split(marker).length,2);
    source=source.replace(marker,'        return out;\n'+marker);
  }
  input.sources[file].content=source;
  input.settings.outputSelection={[file]:{'CandidatePools':['abi','evm.deployedBytecode.object']}};
  const result=JSON.parse(solc.compile(JSON.stringify(input)));
  const errors=(result.errors??[]).filter(e=>e.severity==='error');
  if(errors.length)throw Error(errors.map(e=>e.formattedMessage).join('\n'));
  const c=result.contracts[file].CandidatePools;
  return {abi:c.abi,runtime:'0x'+c.evm.deployedBytecode.object,sourceHash:compilerInputHash(input)};
}

export async function profileCandidatePhases(spec,output) {
  const gasLimit=BigInt(spec.gasLimit??50_000_000);
  console.log('Compiling in-memory candidate phase meters; production files remain unchanged.');
  const probe=await compilePhaseProbe();
  const noDepth=await compileWithoutDepth();
  const discoverNoDepth=await compileWithoutDepth(true);
  const f=await chainFixture({deployed:spec.deployed===true,gasLimit});
  const contract={address:f.contracts.CandidatePools.address,abi:probe.abi};
  const override={[contract.address]:{code:probe.runtime}};
  const report={chainId:4663,spec,sourceHash:f.artifacts.CandidatePools.sourceHash,probeSourceHash:probe.sourceHash,noDepthSourceHash:noDepth.sourceHash,discoverNoDepthSourceHash:discoverNoDepth.sourceHash,optimizer:probe.optimizer,
    note:'All builds use production optimizer settings. Internal meters include instrumentation overhead and exclude result packing/outer ABI, so they are not deployed gas totals. probe includes singlePool, batch and insert; singlePool includes some insert work. batch includes slot0 and liquidity calls; these counters overlap and must not be summed. No-depth marks unmeasured pools unknown and disables early zero filtering, which may expand discovery. Discovery-only stops before connectivity. Unmetered discovery-only has no valid candidate output. No signatures or broadcasts.',results:[]};
  await fs.mkdir(path.dirname(output),{recursive:true});
  const save=()=>fs.writeFile(output,json(report));
  for(const group of spec.intermediateGroups??[{label:'configured',tokens:spec.intermediates}])
  for(const sample of spec.tokens)for(const buy of spec.inputs)for(const maxHops of [spec.maxHops??4].flat()){
    await f.refreshSnapshot();
    const request=f.discovery(buy.token,sample.token,{intermediates:group.tokens,maxHops,configuredHooks:true});
    const row={group:group.label,token:sample.token,input:buy.token,inputSymbol:buy.symbol,maxHops,block:f.block,
      sourceCounts:{v2Factories:request.v2Sources.length,v3FeeTiers:request.v3Sources.reduce((n,s)=>n+s.feeTiers.length,0),v4Templates:request.v4Sources.reduce((n,s)=>n+s.templates.length,0)},runs:[]};
    report.results.push(row);
    let baseline;
    for(const [name,skipDepth,discoveryOnly] of [['production',false,false],['without-depth',true,false],['unmetered-discovery-without-depth',true,true],['profile-connected',false,false],['profile-without-depth',true,false],['discovery-only',false,true],['discovery-without-depth',true,true]]){
      const run={name};row.runs.push(run);const start=Date.now();
      try{
        if(name==='production'){
          baseline=await f.call(f.legacyCandidate,'findCandidates',[request]);
          run.candidates=baseline;
        }else if(name==='without-depth'){
          run.candidates=await f.call({address:contract.address,abi:noDepth.abi},'findCandidates',[request],{[contract.address]:{code:noDepth.runtime}});
        }else if(name==='unmetered-discovery-without-depth'){
          await f.call({address:contract.address,abi:discoverNoDepth.abi},'findCandidates',[request],{[contract.address]:{code:discoverNoDepth.runtime}});
          run.completed=true;
        }else{
          const stats=await f.call(contract,'profileCandidates',[request,skipDepth,discoveryOnly],override);
          run.stats=stats;
          if(name==='profile-connected'&&baseline){assert.equal(stats.hasRoute,baseline.hasRoute);run.routeStatusMatchesProduction=true;}
          run.v4TemplateChecks=stats.pairs*BigInt(row.sourceCounts.v4Templates);
        }
      }catch(e){run.error={message:e.message,data:e.data};}
      run.ms=Date.now()-start;
      console.log(`${group.label} ${buy.symbol} ${sample.token} hops=${maxHops} ${name}: ${run.error?.message??`total=${run.stats?.total??'unmetered'}, probe=${run.stats?.probe??'-'}, batch=${run.stats?.batch??'-'}, connected=${run.stats?.connected??'-'}`}`);
      await save();
    }
  }
  await save();console.log('Read-only candidate phase report:',output);return report;
}
