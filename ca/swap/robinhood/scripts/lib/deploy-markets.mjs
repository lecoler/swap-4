import path from 'node:path';
import { createWalletClient, encodeDeployData, getAddress, getContractAddress, http, keccak256, toHex, formatEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createAddressFromString, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { ROOT, compilerInput, compilerInputHash } from '../compile.mjs';
import { NAMES, loadArtifacts, json } from '../validate-chain.mjs';
import { HELPER_NAMES, helperArgs } from './market-helpers.mjs';
import { localVM } from '../../test/vm.mjs';

export const MARKET_NAMES=[...HELPER_NAMES,'PonsV2CurveAdapter','FlapCurveAdapter'];
export const MARKET_MANIFEST='deployments/robinhood-markets-v1.json';
const FACTORY='0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e';
const PORTAL='0x26605f322f7ff986f381bb9a6e3f5dab0beaeb09';
export const marketArgs=(name,contracts,executor)=>name==='PonsV2CurveAdapter'?[executor,FACTORY]
  :name==='FlapCurveAdapter'?[executor,PORTAL,8]:helperArgs(name,contracts);

export async function deployMarkets({execute,verifyOnly,requestedHash,publicClient,chain,RPC,GAS_PRICE_CAP,TOTAL_COST_CAP,readJson,writeJson,check}) {
  const baseFile='deployments/robinhood-mainnet-v7.json',file=path.join(ROOT,MARKET_MANIFEST);
  const base=await readJson(path.join(ROOT,baseFile)),core=await loadArtifacts();
  check(base?.status==='complete'&&base.chainId===4663,'Missing verified core deployment');
  check(await publicClient.getChainId()===4663,'RPC chain mismatch');
  const hash=compilerInputHash(await compilerInput()),artifacts={...core};
  for(const name of MARKET_NAMES){
    artifacts[name]=await readJson(path.join(ROOT,'artifacts',`${name}.json`));
    check(artifacts[name]?.sourceHash===hash,`Stale artifact: ${name}`);
  }
  let manifest=await readJson(file),account;
  check(!manifest||manifest.sourceHash===hash,'Market manifest belongs to different sources');
  const owner=getAddress(base.owner);
  if(!verifyOnly){
    check(/^0x[0-9a-fA-F]{64}$/.test(process.env.PRIVATE_KEY??''),'PRIVATE_KEY is missing or invalid');
    try{account=privateKeyToAccount(process.env.PRIVATE_KEY);}catch{throw Error('PRIVATE_KEY is invalid');}
    check(account.address===owner,'Market signer differs from core owner');
  }
  const reused={};
  for(const name of NAMES){
    const row=base.deployments[name];
    const creation=encodeDeployData({abi:core[name].abi,bytecode:core[name].bytecode,args:row.constructorArgs});
    check(keccak256(creation)===row.creationHash,`Core creation bytes changed: ${name}`);
    const code=await publicClient.getCode({address:base.contracts[name]});
    check(code&&keccak256(code)===row.runtimeHash,`Core runtime mismatch: ${name}`);
    const receipt=await publicClient.getTransactionReceipt({hash:row.transactionHash});
    check(receipt.status==='success'&&getAddress(receipt.contractAddress)===base.contracts[name],`Core receipt mismatch: ${name}`);
    reused[base.contracts[name]]={code};
  }
  for(const address of [FACTORY,PORTAL]){
    const code=await publicClient.getCode({address});check(code&&code!=='0x','Missing protocol dependency');reused[address]={code};
  }
  const pending=await publicClient.getTransactionCount({address:owner,blockTag:'pending'});
  const startNonce=BigInt(manifest?.startNonce??pending),v=await localVM(artifacts,{sender:owner,nonce:startNonce});
  for(const [address,{code}] of Object.entries(reused))await v.vm.stateManager.putCode(createAddressFromString(address),hexToBytes(code));
  const contracts={},overrides={},rows=[],deployments=manifest?.deployments??{};
  const price=await publicClient.getGasPrice();check(price<=GAS_PRICE_CAP,'Gas price exceeds cap');
  for(let i=0;i<MARKET_NAMES.length;i++){
    const name=MARKET_NAMES[i],artifact=artifacts[name],nonce=startNonce+BigInt(i);
    const args=marketArgs(name,contracts,base.contracts.SwapExecutor),constructed=await v.deploy(name,args);
    const address=getContractAddress({from:owner,nonce});check(constructed.address===address,`Local address mismatch: ${name}`);
    contracts[name]=constructed;
    const runtime=bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(address))),runtimeHash=keccak256(runtime);
    const data=encodeDeployData({abi:artifact.abi,bytecode:artifact.bytecode,args}),code=await publicClient.getCode({address});
    const row={name,address,nonce:nonce.toString(),constructorArgs:args,creationHash:keccak256(data),runtimeHash};
    if(code&&code!=='0x'){
      const recorded=deployments[name];check(recorded?.transactionHash&&recorded.address===address,`Occupied address without deployment: ${name}`);
      const receipt=await publicClient.getTransactionReceipt({hash:recorded.transactionHash});
      check(receipt.status==='success'&&getAddress(receipt.contractAddress)===address&&keccak256(code)===runtimeHash,`Deployed contract mismatch: ${name}`);
      deployments[name]={...recorded,status:'confirmed',runtimeHash,blockNumber:receipt.blockNumber.toString(),gasUsed:receipt.gasUsed.toString(),effectiveGasPrice:receipt.effectiveGasPrice.toString()};
      rows.push({...row,status:'confirmed'});
    }else{
      check(!verifyOnly,`Missing deployed market contract: ${name}`);check(!deployments[name],`Recorded transaction unresolved: ${name}`);
      const estimated=BigInt(await publicClient.request({method:'eth_estimateGas',params:[{from:owner,data,nonce:toHex(nonce),gasPrice:toHex(GAS_PRICE_CAP)},'latest',{...overrides,[owner]:{nonce:toHex(nonce)}}]}));
      rows.push({...row,status:'pending',estimatedGas:estimated.toString(),gasLimit:((estimated*120n+99n)/100n).toString()});
    }
    overrides[address]={code:runtime};
  }
  const addresses=Object.fromEntries(Object.entries(contracts).map(([n,c])=>[n,c.address]));
  const remaining=rows.filter(r=>r.status==='pending'),maxCost=remaining.reduce((n,r)=>n+BigInt(r.gasLimit)*GAS_PRICE_CAP,0n);
  check(maxCost<=TOTAL_COST_CAP,'Market deployment exceeds total cost cap');
  if(remaining.length){
    check(pending===await publicClient.getTransactionCount({address:owner,blockTag:'latest'}),'Signer has pending transactions');
    check(BigInt(pending)===BigInt(remaining[0].nonce),'Signer nonce changed');
    check(await publicClient.getBalance({address:owner})>=maxCost,'Insufficient deployment balance');
  }
  const preview={chainId:4663,owner,startNonce:startNonce.toString(),sourceHash:hash,executor:base.contracts.SwapExecutor,contracts:addresses,rows,
    gasPriceCapWei:GAS_PRICE_CAP.toString(),maximumRemainingCostEth:formatEther(maxCost)};
  const previewHash=keccak256(toHex(json(preview)));
  await writeJson(path.resolve(ROOT,'../../../.tmp/launchpad-validation/deployment-preview.json'),{...preview,previewHash});
  console.log(json({mode:verifyOnly?'verify':execute?'execute':'preview',...preview,previewHash,
    estimatedCostEth:formatEther(remaining.reduce((n,r)=>n+BigInt(r.estimatedGas)*price,0n))}));
  if(!execute&&!verifyOnly)return;
  if(execute&&remaining.length){
    check(previewHash===requestedHash,'Market preview changed; inspect the new preview');
    manifest??={chainId:4663,revision:`robinhood-markets-${hash.slice(0,12)}-${addresses.MarketLens.slice(-8)}`,status:'deploying',owner,
      startNonce:startNonce.toString(),sourceHash:hash,compiler:artifacts.MarketLens.compiler,baseManifest:path.basename(baseFile),executor:base.contracts.SwapExecutor,contracts:addresses,deployments};
    manifest.deployments=deployments;await writeJson(file,manifest);
    const wallet=createWalletClient({account,chain,transport:http(RPC,{timeout:60_000,retryCount:0})});
    for(const row of remaining){
      const nonce=Number(row.nonce);check(await publicClient.getTransactionCount({address:owner,blockTag:'pending'})===nonce,'Nonce changed during deployment');
      const gasPrice=(await publicClient.getGasPrice())*120n/100n;check(gasPrice<=GAS_PRICE_CAP,'Gas price exceeds cap');
      const artifact=artifacts[row.name],data=encodeDeployData({abi:artifact.abi,bytecode:artifact.bytecode,args:row.constructorArgs});
      check(await publicClient.estimateGas({account:owner,data,gasPrice:GAS_PRICE_CAP})<=BigInt(row.gasLimit),'Creation gas exceeds preview');
      const serialized=await account.signTransaction({chainId:4663,type:'legacy',nonce,gas:BigInt(row.gasLimit),gasPrice,value:0n,data});
      const transactionHash=keccak256(serialized);
      manifest.deployments[row.name]={...row,transactionHash,status:'signed'};await writeJson(file,manifest);
      const sent=await wallet.sendRawTransaction({serializedTransaction:serialized});check(sent===transactionHash,'Broadcast hash mismatch');
      manifest.deployments[row.name].status='broadcast';await writeJson(file,manifest);
      const receipt=await publicClient.waitForTransactionReceipt({hash:sent,confirmations:1,timeout:120_000});
      const code=await publicClient.getCode({address:row.address});
      check(receipt.status==='success'&&getAddress(receipt.contractAddress)===row.address&&keccak256(code)===row.runtimeHash,`Market deployment failed: ${row.name}`);
      manifest.deployments[row.name]={...manifest.deployments[row.name],status:'confirmed',blockNumber:receipt.blockNumber.toString(),gasUsed:receipt.gasUsed.toString(),effectiveGasPrice:receipt.effectiveGasPrice.toString()};
      await writeJson(file,manifest);console.log(`${row.name}: ${row.address}, transaction ${sent}`);
    }
  }
  const expected={PoolClassifier:{marketLens:addresses.MarketLens},TokenPriceLens:{marketLens:addresses.MarketLens,classifier:addresses.PoolClassifier},
    PonsV2CurveAdapter:{executor:base.contracts.SwapExecutor,factory:FACTORY,chainId:4663n},FlapCurveAdapter:{executor:base.contracts.SwapExecutor,portal:PORTAL,getterVersion:8,chainId:4663n}};
  for(const [name,fields] of Object.entries(expected))for(const [field,value] of Object.entries(fields)){
    const got=await publicClient.readContract({address:addresses[name],abi:artifacts[name].abi,functionName:field});
    check(String(got).toLowerCase()===String(value).toLowerCase(),`Binding mismatch: ${name}.${field}`);
  }
  manifest.status='complete';manifest.verifiedAt=new Date().toISOString();await writeJson(file,manifest);
  console.log('Nine market contracts and seven unchanged core contracts verified.');
}
