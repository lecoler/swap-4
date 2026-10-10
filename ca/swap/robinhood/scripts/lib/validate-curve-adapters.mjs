import fs from 'node:fs/promises';
import { bytesToHex, createAddressFromString, hexToBytes } from '@ethereumjs/util';
import { encodeAbiParameters, parseAbiParameters, parseAbi, decodeErrorResult, keccak256 } from 'viem';
import { chainFixture, loadArtifacts, json, CHAIN } from '../validate-chain.mjs';
import { ROOT, compile } from '../compile.mjs';
import { localVM, USER, ZERO, MAX } from '../../test/vm.mjs';
import { rpc } from '../../../../../scripts/lib/robinhood-v4-validation.mjs';
import { CURRENT_MARKET_MANIFEST } from './market-helpers.mjs';

const FACTORY = '0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e';
const PORTAL = '0x26605f322f7ff986f381bb9a6e3f5dab0beaeb09';
export const CURVE_NAMES = ['PonsV2CurveAdapter', 'FlapCurveAdapter'];
const encode = (t, v) => encodeAbiParameters(parseAbiParameters(t), v);
export async function curveCandidate(executor, artifacts) {
  const e = await localVM(artifacts, { nonce: 20000n });
  for (const a of [FACTORY, PORTAL]) await e.vm.stateManager.putCode(createAddressFromString(a), hexToBytes('0x00'));
  const contracts = {
    PonsV2CurveAdapter: await e.deploy('PonsV2CurveAdapter', [executor, FACTORY]),
    FlapCurveAdapter: await e.deploy('FlapCurveAdapter', [executor, PORTAL, 8]),
  };
  const overrides = {};
  for (const c of Object.values(contracts)) overrides[c.address] = { code: bytesToHex(await e.vm.stateManager.getCode(createAddressFromString(c.address))) };
  return { contracts, overrides };
}
export async function validateCurveAdapters(inventory, output, tokenFilter, matrix = false, deployed=false) {
  const artifacts = await loadArtifacts();
  for (const name of CURVE_NAMES) {
    artifacts[name] = JSON.parse(await fs.readFile(`${ROOT}/artifacts/${name}.json`, 'utf8'));
    if (artifacts[name].sourceHash !== artifacts.SwapExecutor.sourceHash) throw Error('Stale curve artifact');
  }
  const live = process.env.SWAP_VALIDATE_LIVE === '1';
  const f = await chainFixture({ artifacts, gasLimit: 30_000_000n,deployed,live });
  const manifest=deployed?JSON.parse(await fs.readFile(`${ROOT}/${CURRENT_MARKET_MANIFEST}`,'utf8')):undefined;
  if(deployed&&!(manifest.status==='complete'&&manifest.sourceHash===artifacts.SwapExecutor.sourceHash&&manifest.executor===f.contracts.SwapExecutor.address))throw Error('Deployed curves mismatch');
  const curves = deployed?{contracts:Object.fromEntries(CURVE_NAMES.map(name=>[name,{address:manifest.contracts[name],abi:artifacts[name].abi}])),overrides:{}}:await curveCandidate(f.contracts.SwapExecutor.address, artifacts);
  for(const [name,c] of Object.entries(curves.contracts)){
    const code=await rpc('eth_getCode',[c.address,'latest']);
    if(deployed?keccak256(code)!==manifest.deployments[name].runtimeHash:code!=='0x')throw Error('Curve simulation/deployment address mismatch');
  }
  Object.assign(f.contracts, curves.contracts); Object.assign(f.overrides, curves.overrides);
  const report = { at: new Date().toISOString(), stateMode: live ? 'latest' : 'snapshot', method: `${deployed?'deployed':'candidate production'} adapters + executor eth_call/estimateGas, real protocol state, verified synthetic caller balance/allowance only`, results: [] };
  for (const row of inventory.rows.filter(r => !r.key && !r.pool && (!tokenFilter || r.token.toLowerCase() === tokenFilter.toLowerCase()))) {
    await f.refreshSnapshot();
    const pons = row.platform === 'pons-v2';
    const token = row.token.toLowerCase();
    const base = (pons ? row.reads.pairToken.value : row.reads.state.value.quoteTokenAddress).toLowerCase();
    const adapter = f.contracts[pons ? 'PonsV2CurveAdapter' : 'FlapCurveAdapter'];
    const data = pons ? encode('(uint8 version,address factory,address curve,address token,address quoteToken)', [{version: 1, factory: FACTORY, curve: row.reads.curve.value, token, quoteToken: base}])
      : encode('(uint8 version,address portal,address token,address quoteToken,bytes extensionData)', [{version: 1, portal: PORTAL, token, quoteToken: base, extensionData: '0x'}]);
    let bought = 10n ** 18n;
    for (const sell of [false, true]) {
      // A zero-reserve market requires a preceding buy; it is covered by a roundtrip fixture separately.
      if (!pons && sell && BigInt(row.reads.state.value.reserve) === 0n) continue;
      const tokenIn = sell ? token : base, tokenOut = sell ? base : token;
      const path = [{tokenIn, tokenOut, adapter: adapter.address, data, context: '0x', protocol: 3}];
      const segment = {tokens: [tokenIn, tokenOut], hopData: [data], recipient: USER, context: '0x'};
      let ei;
      for (const eo of [false, true]) {
        const r = {platform: row.platform, token, base, sell, mode: eo ? 'EO' : 'EI', block: f.block}; report.results.push(r);
        try {
          const amount = eo ? ei.amountOut / 2n : sell ? bought / 4n : base === ZERO ? 10n ** 14n : 100_000n;
          const q = await f.call(f.contracts.FixedRouteQuoter, 'quotePath', [path, sell ? 1n : 0n, eo, amount, {recipient: USER, finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0}]);
          r.quote = q;
          if (!eo) { ei = q; if (!sell) bought = q.amountOut; }
          if (eo) {
            const local = await f.call(adapter, 'quoteExactOutput', [segment, amount]);
            const previous = await f.call(adapter, 'quoteExactInput', [segment, local.amountInSpent - 1n]);
            r.eoInvariant = {amount, local, previous};
            if (!pons) r.portalState = await f.call({address:PORTAL,abi:parseAbi(['function getTokenV8Safe(address) view returns(uint256[18])'])}, 'getTokenV8Safe', [token]);
            if (local.amountOutReceived < amount || previous.amountOutReceived >= amount) throw Error('EO minimal-input invariant failed');
            r.predecessorOut = previous.amountOutReceived;
          }
          r.execution = await f.execute(q, tokenIn, tokenOut, amount, eo);
          if (r.execution.result.amountOutReceived < (eo ? amount : q.amountOut)) throw Error('Net output below quote');
          if (r.execution.result.amountInSpent > q.amountIn) throw Error('Spent above quote');
          r.ok = true;
        } catch (e) {
          let decoded; try { decoded = decodeErrorResult({abi: Object.values(artifacts).flatMap(a => a.abi), data: e.data}); } catch {}
          r.ok = false; r.error = {message: e.message, data: e.data, decoded};
        }
        console.log(`${r.platform} ${token} ${sell ? 'sell' : 'buy'} ${r.mode}: ${r.ok ? 'pass gas=' + r.execution.gas : JSON.stringify(r.error, (_k,v) => typeof v === 'bigint' ? v.toString() : v)}`);
        await fs.writeFile(output, json(report));
      }
    }
  }
  if (matrix) {
    const curveRows=inventory.rows.filter(r=>!r.key&&!r.pool);
    const leg=(row,sell)=>{
      const pons=row.platform==='pons-v2',token=row.token.toLowerCase();
      const base=(pons?row.reads.pairToken.value:row.reads.state.value.quoteTokenAddress).toLowerCase();
      const data=pons?encode('(uint8,address,address,address,address)',[[1,FACTORY,row.reads.curve.value,token,base]])
        :encode('(uint8,address,address,address,bytes)',[[1,PORTAL,token,base,'0x']]);
      return {tokenIn:sell?token:base,tokenOut:sell?base:token,adapter:f.contracts[pons?'PonsV2CurveAdapter':'FlapCurveAdapter'].address,data,context:'0x',protocol:3};
    };
    const pons=curveRows.find(r=>r.platform==='pons-v2'),flap=curveRows.find(r=>r.platform==='flap'),tax=curveRows.find(r=>r.token.toLowerCase()==='0x82210973e5f355da8277bfaa6a844520ea867777');
    const wrap=reverse=>({tokenIn:reverse?CHAIN.weth:ZERO,tokenOut:reverse?ZERO:CHAIN.weth,adapter:ZERO,data:'0x',context:'0x',protocol:0});
    const bridge=reverse=>({tokenIn:reverse?CHAIN.usdg:CHAIN.weth,tokenOut:reverse?CHAIN.weth:CHAIN.usdg,adapter:f.contracts.UniswapV3Adapter.address,
      data:encode('address,uint24',['0x52e65b17fb6e5ba00ed806f37afcd2daa50271ca',100]),context:'0x',protocol:1});
    const cases=[
      ['USDG-V3-FlapTax',[bridge(true),wrap(true),leg(tax,false)],0n,100000n],
      ['FlapTax-V3-USDG',[leg(tax,true),wrap(false),bridge(false)],1n,10n**18n],
      ['Pons-FlapTax',[leg(pons,true),leg(tax,false)],1n,10n**18n],
      ['Pons-V3-FlapUSDG',[leg(pons,true),wrap(false),bridge(false),leg(flap,false)],1n,10n**18n],
      ['FlapUSDG-V3-Pons',[leg(flap,true),bridge(true),wrap(true),leg(pons,false)],1n,10n**18n],
    ];
    for(const [name,path,feeEdge,input] of cases) {
      await f.refreshSnapshot();let previous;
      for(const eo of [false,true]) {
        const r={name,mode:eo?'EO':'EI',block:f.block};report.results.push(r);
        try {
          const amount=eo?previous.amountOut/2n:input;
          const q=await f.call(f.contracts.FixedRouteQuoter,'quotePath',[path,feeEdge,eo,amount,{recipient:USER,finalTransferBps:0,feeCollectionBps:0,feePayoutBps:0}]);
          r.quote=q;previous=q;r.execution=await f.execute(q,path[0].tokenIn,path.at(-1).tokenOut,amount,eo);
          if(r.execution.result.amountOutReceived<(eo?amount:q.amountOut)||r.execution.result.amountInSpent>q.amountIn)throw Error('Matrix quote/execution mismatch');r.ok=true;
        }catch(e){r.ok=false;r.error={message:e.message,data:e.data};}
        console.log(`${name} ${r.mode}: ${r.ok?'pass gas='+r.execution.gas:json(r.error)}`);await fs.writeFile(output,json(report));
      }
    }
    const built=await compile({tests:true}),vm=await localVM(built.artifacts,{nonce:30000n}),probe=await vm.deploy('CurveRoundTripProbe');
    f.overrides[probe.address]={code:bytesToHex(await vm.vm.stateManager.getCode(createAddressFromString(probe.address))),balance:'0x56bc75e2d63100000'};
    for(const row of curveRows.filter(r=>r.platform.startsWith('flap')&&r.reads.state.value.quoteTokenAddress.toLowerCase()===ZERO))for(const eo of [false,true]){
      await f.refreshSnapshot();const r={name:'Flap funded roundtrip',token:row.token,mode:eo?'EO':'EI',block:f.block};report.results.push(r);
      try{
        const args=[f.contracts.SwapExecutor.address,f.contracts.FixedRouteQuoter.address,f.contracts.FlapCurveAdapter.address,PORTAL,row.token,10n**14n,eo];
        r.execution=await f.call(probe,'run',args);r.gas=await f.estimate(probe,'run',args);r.ok=true;
      }catch(e){r.ok=false;r.error={message:e.message,data:e.data};}
      console.log(`${r.name} ${row.token} ${r.mode}: ${r.ok?'pass gas='+r.gas:json(r.error)}`);await fs.writeFile(output,json(report));
    }
  }
  return report;
}
