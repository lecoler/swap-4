import fs from 'node:fs/promises';
import path from 'node:path';
import { createPublicClient, createWalletClient, defineChain, encodeDeployData, getAddress, getContractAddress, http, keccak256, toHex, formatEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createAddressFromString, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { localVM } from '../test/vm.mjs';
import { ROOT } from './compile.mjs';
import { CHAIN, NAMES, loadArtifacts, candidateDeployment, deploymentArgs, json } from './validate-chain.mjs';
import { helperArtifacts, helperArgs, CURRENT_MARKET_MANIFEST } from './lib/market-helpers.mjs';
import { MARKET_NAMES, MARKET_MANIFEST } from './lib/deploy-markets.mjs';
import { reviewedUpgradeGas } from './lib/deployment-preview.mjs';

const rpcIndex = process.argv.indexOf('--rpc');
const RPC = rpcIndex < 0 ? 'https://rpc.mainnet.chain.robinhood.com' : process.argv[rpcIndex + 1];
const rpcUrl = new URL(RPC);
if (rpcUrl.protocol !== 'https:' || rpcUrl.username || rpcUrl.password || rpcUrl.search || rpcUrl.hash) throw Error('Use a public HTTPS RPC without credentials or query parameters');
const GAS_PRICE_CAP = 100_000_000n;
const TOTAL_COST_CAP = 5_000_000_000_000_000n;
const manifestPath = path.join(ROOT, 'deployments/robinhood-mainnet-v3.json');
const previewPath = path.resolve(ROOT, '../../../.tmp/swap-aggregator-v3-deployment-preview.json');
const chain = defineChain({ id: 4663, name: 'Robinhood', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const publicClient = createPublicClient({ chain, transport: http(RPC, { timeout: 60_000, retryCount: 2 }) });
const readJson = async (file) => fs.readFile(file, 'utf8').then(JSON.parse).catch((e) => { if (e.code === 'ENOENT') return null;throw e; });
const writeJson = async (file, value) => { await fs.mkdir(path.dirname(file), { recursive: true });await fs.writeFile(file + '.tmp', json(value));await fs.rename(file + '.tmp', file); };
const check = (ok, message) => { if (!ok) throw Error(message); };

async function main() {
  const args = process.argv.slice(2), execute = args.includes('--execute'), verifyOnly = args.includes('--verify');
  const hashIndex = args.indexOf('--preview-hash'), requestedHash = hashIndex < 0 ? null : args[hashIndex + 1];
  const known = new Set(['--production', '--execute', '--verify', '--candidate-only', '--path-only', '--markets-only', '--price-only', '--tax-only', '--preview-hash', requestedHash, '--rpc', RPC]);
  check(args.every((a) => known.has(a)), 'Unsupported deployment argument');
  check(!execute || !!requestedHash, 'Execution requires the reviewed preview hash');
  check(!execute || !verifyOnly, 'Choose execute or verify');
  check(['--production','--candidate-only','--path-only','--markets-only','--price-only','--tax-only'].filter(flag=>args.includes(flag)).length<=1,'Choose one upgrade target');
  if(args.includes('--production'))return (await import('./lib/deploy-production.mjs')).deployProduction({execute,verifyOnly,requestedHash,
    publicClient,chain,RPC,GAS_PRICE_CAP,TOTAL_COST_CAP,readJson,writeJson,check});
  if(args.includes('--price-only'))return deploySingle({execute,verifyOnly,requestedHash,name:'TokenPriceLens',
    baseFile:path.join(ROOT,MARKET_MANIFEST),outputFile:CURRENT_MARKET_MANIFEST});
  if(args.includes('--tax-only'))return (await import('./lib/deploy-tax-simulator.mjs')).deployTaxSimulator({execute,verifyOnly,requestedHash,
    publicClient,chain,RPC,GAS_PRICE_CAP,TOTAL_COST_CAP,readJson,writeJson,check});
  if(args.includes('--markets-only'))return (await import('./lib/deploy-markets.mjs')).deployMarkets({execute,verifyOnly,requestedHash,
    publicClient,chain,RPC,GAS_PRICE_CAP,TOTAL_COST_CAP,readJson,writeJson,check});
  if(args.includes('--candidate-only'))return deploySingle({execute,verifyOnly,requestedHash,name:'CandidatePools',
    baseFile:path.join(ROOT,'deployments/robinhood-mainnet-v8.json'),outputFile:'deployments/robinhood-mainnet-v9.json'});
  if(args.includes('--path-only'))return deploySingle({execute,verifyOnly,requestedHash,name:'PathQuoter',
    baseFile:path.join(ROOT,'deployments/robinhood-mainnet-v5.json'),outputFile:'deployments/robinhood-mainnet-v6.json'});
  const artifacts = await loadArtifacts();
  check(await publicClient.getChainId() === 4663, 'RPC chain mismatch');
  let manifest = await readJson(manifestPath);
  check(!manifest || manifest.sourceHash === artifacts.SwapExecutor.sourceHash, 'Existing deployment belongs to different sources; do not overwrite it');
  let account;
  if (!verifyOnly) {
    check(/^0x[0-9a-fA-F]{64}$/.test(process.env.PRIVATE_KEY ?? ''), 'PRIVATE_KEY is missing or invalid');
    try { account = privateKeyToAccount(process.env.PRIVATE_KEY); } catch { throw Error('PRIVATE_KEY is invalid'); }
  }
  const owner = verifyOnly ? manifest?.owner : account.address;
  check(!!owner, 'No completed deployment manifest');
  check(!manifest || manifest.owner === owner, 'Deployment owner does not match signer');
  const pendingNonce = await publicClient.getTransactionCount({ address: owner, blockTag: 'pending' });
  const latestNonce = await publicClient.getTransactionCount({ address: owner, blockTag: 'latest' });
  const startNonce = manifest ? BigInt(manifest.startNonce) : BigInt(pendingNonce);
  const candidate = await candidateDeployment(artifacts, { sender: owner, nonce: startNonce });
  const addresses = Object.fromEntries(NAMES.map((n) => [n, candidate.contracts[n].address]));
  const deployments = manifest?.deployments ?? {};
  const previewRows = [];
  const block = await publicClient.getBlockNumber();
  for (const [name, address] of Object.entries(CHAIN).filter(([n]) => n !== 'nvda'))check((await publicClient.getCode({ address, blockNumber: block }))?.length > 2, `Missing dependency ${name}`);
  const gasPrice = await publicClient.getGasPrice();
  check(gasPrice <= GAS_PRICE_CAP, 'Gas price exceeds the deployment cap');
  const prior = {};
  for (let i = 0;i < NAMES.length;i++) {
    const name = NAMES[i], a = artifacts[name], address = addresses[name], nonce = startNonce + BigInt(i);
    check(address === getContractAddress({ from: owner, nonce }), `Local CREATE address mismatch: ${name}`);
    const runtime = candidate.overrides[address].code;
    const code = await publicClient.getCode({ address, blockNumber: block });
    const existing = deployments[name];
    if (code && code !== '0x') {
      check(!!existing, `Occupied address without our recorded transaction: ${name}`);
      check(keccak256(code) === keccak256(runtime), `Runtime mismatch: ${name}`);
      const receipt = await publicClient.getTransactionReceipt({ hash: existing.transactionHash });
      check(receipt.status === 'success' && getAddress(receipt.contractAddress) === address, `Receipt mismatch: ${name}`);
      deployments[name] = { ...existing, status: 'confirmed', runtimeHash: keccak256(code), blockNumber: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString(), effectiveGasPrice: receipt.effectiveGasPrice.toString() };
      previewRows.push({ name, address, nonce: nonce.toString(), status: 'confirmed', runtimeHash: keccak256(runtime) });
    } else {
      check(!verifyOnly, `Deployed contract missing: ${name}`);
      check(!existing, `Recorded transaction pending or missing: ${name}; inspect its receipt before retrying`);
      const constructorArgs = deploymentArgs(name, candidate.contracts, owner);
      const data = encodeDeployData({ abi: a.abi, bytecode: a.bytecode, args: constructorArgs });
      const estimated = BigInt(await publicClient.request({ method: 'eth_estimateGas', params: [{ from: owner, data, nonce: toHex(nonce), gasPrice: toHex(GAS_PRICE_CAP) }, toHex(block), { ...prior, [owner]: { nonce: toHex(nonce) } }] }));
      const gas = (estimated * 120n + 99n) / 100n;
      previewRows.push({ name, address, nonce: nonce.toString(), status: 'pending', constructorArgs, creationHash: keccak256(data), runtimeHash: keccak256(runtime), estimatedGas: estimated.toString(), gasLimit: gas.toString() });
    }
    prior[address] = candidate.overrides[address];
  }
  const remaining = previewRows.filter((r) => r.status === 'pending');
  const maximumCost = remaining.reduce((n, r) => n + BigInt(r.gasLimit) * GAS_PRICE_CAP, 0n);
  check(maximumCost <= TOTAL_COST_CAP, 'Deployment total cost exceeds 0.005 ETH cap');
  const balance = await publicClient.getBalance({ address: owner });
  check(balance >= maximumCost, 'Deployment account has insufficient ETH for the capped cost');
  if (remaining.length) {
    check(latestNonce === pendingNonce, 'Signer has pending transactions; wait before predicting deployments');
    check(BigInt(pendingNonce) === BigInt(remaining[0].nonce), 'Signer nonce changed; cannot continue this deployment');
  }
  const preview = { chainId: 4663, owner, startNonce: startNonce.toString(), sourceHash: artifacts.SwapExecutor.sourceHash,
    compiler: artifacts.SwapExecutor.compiler, contracts: addresses, gasPriceWei: gasPrice.toString(), gasPriceCapWei: GAS_PRICE_CAP.toString(),
    maximumRemainingCostWei: maximumCost.toString(), maximumRemainingCostEth: formatEther(maximumCost), rows: previewRows };
  // Approval binds the fee ceiling, not the continuously changing spot gas price.
  const previewHash = keccak256(toHex(json({ ...preview, gasPriceWei: preview.gasPriceCapWei })));
  await writeJson(previewPath, { ...preview, previewHash });
  console.log(json({ mode: verifyOnly ? 'verify' : execute ? 'execute' : 'preview', previewHash, chainId: 4663, owner, contracts: addresses,
    remaining: remaining.length, estimatedCostEth: formatEther(remaining.reduce((n, r) => n + BigInt(r.estimatedGas) * gasPrice, 0n)), maximumRemainingCostEth: formatEther(maximumCost) }));
  if (!execute && !verifyOnly) return;
  if (execute && remaining.length) {
    check(previewHash === requestedHash, 'Preview changed; review the new preview before execution');
    manifest ??= { chainId: 4663, revision: `robinhood-${artifacts.SwapExecutor.sourceHash.slice(0, 12)}-${addresses.SwapExecutor.slice(-8)}`, status: 'deploying', owner,
      startNonce: startNonce.toString(), sourceHash: artifacts.SwapExecutor.sourceHash, compiler: artifacts.SwapExecutor.compiler, contracts: addresses, deployments: {} };
    manifest.deployments = deployments;
    await writeJson(manifestPath, manifest);
    const wallet = createWalletClient({ account, chain, transport: http(RPC, { timeout: 60_000, retryCount: 0 }) });
    for (const row of remaining) {
      const nonce = Number(row.nonce);
      check(await publicClient.getTransactionCount({ address: owner, blockTag: 'pending' }) === nonce, 'Nonce changed during deployment');
      const price = (await publicClient.getGasPrice()) * 120n / 100n;check(price <= GAS_PRICE_CAP, 'Gas price exceeds cap');
      const artifact = artifacts[row.name];
      const data = encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: row.constructorArgs });
      const gas = await publicClient.estimateGas({ account: owner, data, gasPrice: GAS_PRICE_CAP });
      check(gas <= BigInt(row.gasLimit), 'Live creation gas exceeds reviewed limit');
      // Save the signed transaction hash before broadcasting, so a timeout cannot cause a duplicate deployment.
      const serialized = await account.signTransaction({ chainId: 4663, type: 'legacy', nonce, gas: BigInt(row.gasLimit), gasPrice: price, value: 0n, data });
      const transactionHash = keccak256(serialized);
      manifest.deployments[row.name] = { ...row, transactionHash, status: 'signed' };
      await writeJson(manifestPath, manifest);
      const sent = await wallet.sendRawTransaction({ serializedTransaction: serialized });
      check(sent === transactionHash, 'Broadcast hash mismatch');
      manifest.deployments[row.name].status = 'broadcast';await writeJson(manifestPath, manifest);
      const receipt = await publicClient.waitForTransactionReceipt({ hash: sent, confirmations: 1, timeout: 120_000 });
      check(receipt.status === 'success' && getAddress(receipt.contractAddress) === row.address, `Deployment failed: ${row.name}`);
      const code = await publicClient.getCode({ address: row.address });check(keccak256(code) === row.runtimeHash, `Deployed bytecode mismatch: ${row.name}`);
      manifest.deployments[row.name] = { ...manifest.deployments[row.name], status: 'confirmed', blockNumber: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString(), effectiveGasPrice: receipt.effectiveGasPrice.toString() };
      await writeJson(manifestPath, manifest);
      console.log(`${row.name}: ${row.address}, transaction ${sent}`);
    }
  }
  // Read back ownership, fee policy and every immutable protocol binding.
  const read = (name, functionName) => publicClient.readContract({ address: addresses[name], abi: artifacts[name].abi, functionName });
  const expected = { SwapExecutor: { owner, wrappedNative: CHAIN.weth }, FixedRouteQuoter: { executor: addresses.SwapExecutor, wrappedNative: CHAIN.weth },
    PathQuoter: { executor: addresses.SwapExecutor, quantityQuoter: addresses.FixedRouteQuoter }, UniswapV2Adapter: { executor: addresses.SwapExecutor, factory: CHAIN.factory2 },
    UniswapV3Adapter: { executor: addresses.SwapExecutor, factory: CHAIN.factory3, quoter: CHAIN.quoter3 }, UniswapV4Adapter: { executor: addresses.SwapExecutor, poolManager: CHAIN.manager, router: CHAIN.router, permit2: CHAIN.permit2 } };
  for (const [name, fields] of Object.entries(expected)) for (const [field, value] of Object.entries(fields))check((await read(name, field)).toLowerCase() === value.toLowerCase(), `Readback mismatch: ${name}.${field}`);
  const fee = await read('SwapExecutor', 'getFeeConfig');
  check(fee.bps === 80n && fee.recipient.toLowerCase() === '0x8f12d7c9f691b242a00d47ea4d9cdef4b83d2f88' &&
    JSON.stringify(fee.tokens.map((a) => a.toLowerCase())) === JSON.stringify([CHAIN.weth, CHAIN.usdg]), 'Fee readback mismatch');
  manifest.status = 'complete';
  manifest.verifiedAt = new Date().toISOString();manifest.feeConfig = fee;
  await writeJson(manifestPath, manifest);
  console.log('All seven runtimes, receipts, ownership, dependencies and fee settings verified.');
}

// Reuse every other deployment only after proving its creation bytes and live
// runtime still match the base manifest. Construct immutable bindings in a local VM.
async function deploySingle({execute,verifyOnly,requestedHash,name:target,baseFile,outputFile}) {
  const file=path.join(ROOT,outputFile);
  check(file!==baseFile,'Upgrade manifest must differ from the base manifest');
  const names=target==='TokenPriceLens'?MARKET_NAMES:NAMES;
  const base=await readJson(baseFile),artifacts=target==='TokenPriceLens'?await helperArtifacts(names):await loadArtifacts(),a=artifacts[target];
  check(base?.status==='complete'&&base.chainId===4663,'Missing verified base deployment');
  check(await publicClient.getChainId()===4663,'RPC chain mismatch');
  let manifest=await readJson(file);
  check(!manifest||manifest.sourceHash===a.sourceHash,'Upgrade manifest belongs to different sources');
  let account;
  if(!verifyOnly){
    check(/^0x[0-9a-fA-F]{64}$/.test(process.env.PRIVATE_KEY??''),'PRIVATE_KEY is missing or invalid');
    try{account=privateKeyToAccount(process.env.PRIVATE_KEY);}catch{throw Error('PRIVATE_KEY is invalid');}
    check(account.address===base.owner,'Upgrade signer differs from deployment owner');
  }
  const owner=base.owner;
  const reusedCode={};
  for(const name of names.filter(n=>n!==target)){
    const row=base.deployments[name];
    const creation=encodeDeployData({abi:artifacts[name].abi,bytecode:artifacts[name].bytecode,args:row.constructorArgs});
    check(keccak256(creation)===row.creationHash,`Unchanged contract has changed creation bytes: ${name}`);
    const code=await publicClient.getCode({address:base.contracts[name]});
    check(code&&keccak256(code)===row.runtimeHash,`Reused runtime mismatch: ${name}`);
    reusedCode[base.contracts[name]]=code;
    const receipt=await publicClient.getTransactionReceipt({hash:row.transactionHash});
    check(receipt.status==='success'&&getAddress(receipt.contractAddress)===base.contracts[name],`Reused receipt mismatch: ${name}`);
  }
  const pending=await publicClient.getTransactionCount({address:owner,blockTag:'pending'});
  const nonce=BigInt(manifest?.upgradeNonce??pending),address=getContractAddress({from:owner,nonce});
  const contracts={...base.contracts,[target]:address};
  const bindings=Object.fromEntries(Object.entries(contracts).map(([n,address])=>[n,{address}]));
  const constructorArgs=target==='TokenPriceLens'?helperArgs(target,bindings):deploymentArgs(target,bindings,owner);
  const v=await localVM(artifacts,{sender:owner,nonce});
  for(const [reused,code] of Object.entries(reusedCode))await v.vm.stateManager.putCode(createAddressFromString(reused),hexToBytes(code));
  const constructed=await v.deploy(target,constructorArgs);
  check(constructed.address===address,'Local CREATE address mismatch');
  const runtime=bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(address)));
  const data=encodeDeployData({abi:a.abi,bytecode:a.bytecode,args:constructorArgs}),runtimeHash=keccak256(runtime);
  const code=await publicClient.getCode({address});const recorded=manifest?.deployments?.[target];
  if(code&&code!=='0x'){
    check(recorded?.transactionHash&&recorded.address===address,'Occupied upgrade address without recorded deployment');
    const receipt=await publicClient.getTransactionReceipt({hash:recorded.transactionHash});
    check(receipt.status==='success'&&getAddress(receipt.contractAddress)===address&&keccak256(code)===runtimeHash,'Upgrade receipt/runtime mismatch');
    manifest.deployments[target]={...recorded,status:'confirmed',runtimeHash,blockNumber:receipt.blockNumber.toString(),gasUsed:receipt.gasUsed.toString(),effectiveGasPrice:receipt.effectiveGasPrice.toString()};
  }else{
    check(!verifyOnly,'Upgrade is not deployed');
    check(!recorded,'Recorded upgrade transaction unresolved; inspect it before retrying');
    check(pending===await publicClient.getTransactionCount({address:owner,blockTag:'latest'}),'Signer has pending transactions');
    check(BigInt(pending)===nonce,'Signer nonce changed');
    const price=await publicClient.getGasPrice();check(price<=GAS_PRICE_CAP,'Gas price exceeds cap');
    const estimated=await publicClient.estimateGas({account:owner,data,gasPrice:GAS_PRICE_CAP});
    const previewFile=path.resolve(ROOT,`../../../.tmp/${target}-upgrade-deployment-preview.json`);
    const reviewed=execute?reviewedUpgradeGas(await readJson(previewFile),requestedHash,estimated):undefined;
    const gas=reviewed?.gas??(estimated*120n+99n)/100n,maxCost=gas*GAS_PRICE_CAP;
    check(maxCost<=TOTAL_COST_CAP,'Upgrade deployment exceeds cost cap');
    check(await publicClient.getBalance({address:owner})>=maxCost,'Insufficient deployment balance');
    const row={name:target,address,nonce:nonce.toString(),constructorArgs,creationHash:keccak256(data),runtimeHash,estimatedGas:(reviewed?.originalEstimate??estimated).toString(),gasLimit:gas.toString()};
    const preview={chainId:4663,owner,sourceHash:a.sourceHash,contracts,row,gasPriceCapWei:GAS_PRICE_CAP.toString(),maximumCostEth:formatEther(maxCost)};
    const previewHash=keccak256(toHex(json(preview)));
    if(execute)check(requestedHash===previewHash,'Upgrade preview changed');
    else await writeJson(previewFile,{...preview,previewHash});
    console.log(json({mode:execute?'execute':'preview',...preview,previewHash,estimatedCostEth:formatEther(estimated*price)}));
    if(!execute)return;
    check(await publicClient.getTransactionCount({address:owner,blockTag:'pending'})===Number(nonce),'Nonce changed before signing');
    const livePrice=(await publicClient.getGasPrice())*120n/100n;check(livePrice<=GAS_PRICE_CAP,'Gas price exceeds cap');
    const serialized=await account.signTransaction({chainId:4663,type:'legacy',nonce:Number(nonce),gas,gasPrice:livePrice,value:0n,data});
    const hash=keccak256(serialized);
    manifest={...base,revision:`robinhood-${a.sourceHash.slice(0,12)}-${address.slice(-8)}`,kind:target==='TokenPriceLens'?'price-upgrade':target==='CandidatePools'?'candidate-upgrade':'path-upgrade',baseManifest:path.basename(baseFile),
      status:'deploying',sourceHash:a.sourceHash,compiler:a.compiler,upgradeNonce:nonce.toString(),contracts,
      deployments:{...base.deployments,[target]:{...row,transactionHash:hash,status:'signed'}}};
    delete manifest.verifiedAt;
    await writeJson(file,manifest);
    const wallet=createWalletClient({account,chain,transport:http(RPC,{timeout:60_000,retryCount:0})});
    const sent=await wallet.sendRawTransaction({serializedTransaction:serialized});check(sent===hash,'Broadcast hash mismatch');
    manifest.deployments[target].status='broadcast';await writeJson(file,manifest);
    const receipt=await publicClient.waitForTransactionReceipt({hash,confirmations:1,timeout:120_000});
    const deployed=await publicClient.getCode({address});
    check(receipt.status==='success'&&getAddress(receipt.contractAddress)===address&&keccak256(deployed)===runtimeHash,'Upgrade deployment verification failed');
    manifest.deployments[target]={...manifest.deployments[target],status:'confirmed',blockNumber:receipt.blockNumber.toString(),gasUsed:receipt.gasUsed.toString(),effectiveGasPrice:receipt.effectiveGasPrice.toString()};
    console.log(`${target}: ${address}, transaction ${hash}`);
  }
  if(target==='PathQuoter'){
    for(const [field,expected] of [['executor',contracts.SwapExecutor],['quantityQuoter',contracts.FixedRouteQuoter]]){
      const actual=await publicClient.readContract({address,abi:a.abi,functionName:field});
      check(actual.toLowerCase()===expected.toLowerCase(),`PathQuoter ${field} binding mismatch`);
    }
  }
  if(target==='TokenPriceLens'){
    for(const [field,expected] of [['marketLens',contracts.MarketLens],['classifier',contracts.PoolClassifier]]){
      const actual=await publicClient.readContract({address,abi:a.abi,functionName:field});
      check(actual.toLowerCase()===expected.toLowerCase(),`TokenPriceLens ${field} binding mismatch`);
    }
  }
  if(target==='CandidatePools'){
    for(const [functionName,args] of [['readV2Snapshots',[[]]],['readV3Snapshots',[[]]],['readV4Snapshots',[CHAIN.manager,[]]]]){
      const values=await publicClient.readContract({address,abi:a.abi,functionName,args});
      check(Array.isArray(values)&&values.length===0,`Candidate snapshot interface mismatch: ${functionName}`);
    }
    const page=await publicClient.readContract({address,abi:a.abi,functionName:'readSnapshotPage',args:[[],0n,0n]});
    check(page.done&&page.values.length===0&&page.nextJob===0n&&page.nextIndex===0n,'Candidate snapshot cursor interface mismatch');
    const identities=await publicClient.readContract({address,abi:a.abi,functionName:'readPoolPage',args:[[],[],0n,0n,0n]});
    check(identities.identities.length===0&&identities.nextIdentity===0n&&identities.snapshots.done,'Candidate identity cursor interface mismatch');
    manifest.capabilities={...manifest.capabilities,poolSnapshots:true,snapshotPages:true,identitySnapshots:true};
  }
  manifest.status='complete';manifest.verifiedAt=new Date().toISOString();
  await writeJson(file,manifest);
  console.log(`${target} upgrade verified; ${names.length-1} existing contracts retained and verified.`);
}

main().catch((error) => {
  // Never serialize an account, environment or RPC error object.
  const message = (error instanceof Error ? error.message : String(error)).replace(/0x[0-9a-fA-F]{64,}/gu, '[redacted-hex]').replace(/https?:\/\/\S+/giu, '[rpc]');
  console.error(message.slice(0, 1600));process.exitCode = 1;
});
