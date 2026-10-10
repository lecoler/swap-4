import path from 'node:path';
import { createWalletClient, encodeDeployData, formatEther, getAddress, http, keccak256, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ROOT } from '../compile.mjs';
import { TAX_MANIFEST, TAX_SAMPLE, taxSimulatorCandidate } from './tax-simulator.mjs';
import { CURRENT_DEPLOYMENT_FILE } from './deployment-files.mjs';

export async function deployTaxSimulator({execute,verifyOnly,requestedHash,publicClient,chain,RPC,GAS_PRICE_CAP,TOTAL_COST_CAP,readJson,writeJson,check}) {
  const file=path.join(ROOT,TAX_MANIFEST), previous=await readJson(file);
  const base=await readJson(path.join(ROOT,CURRENT_DEPLOYMENT_FILE));
  check(base?.status==='complete','Missing core manifest');
  const deployer=previous?.owner??base.auxiliaryDeployer??base.owner;
  const pending=await publicClient.getTransactionCount({address:deployer,blockTag:'pending'});
  const nonce=BigInt(previous?.nonce??pending), candidate=await taxSimulatorCandidate(publicClient,nonce,{owner:deployer});
  const {artifact,args,contract,runtime,owner,executor,quoter}=candidate;
  const data=encodeDeployData({abi:artifact.abi,bytecode:artifact.bytecode,args}), runtimeHash=keccak256(runtime);
  check(!previous||previous.creationHash===keccak256(data),'Tax helper manifest belongs to different code');
  const verify=async()=>{
    check(previous?.transactionHash,'Missing tax deployment receipt');
    const receipt=await publicClient.getTransactionReceipt({hash:previous.transactionHash});
    const code=await publicClient.getCode({address:contract.address});
    check(receipt.status==='success'&&getAddress(receipt.contractAddress)===contract.address&&keccak256(code)===runtimeHash,'Tax deployment mismatch');
    for(const [name,value] of Object.entries({owner,executor,quoter})){
      const got=await publicClient.readContract({address:contract.address,abi:artifact.abi,functionName:name});
      check(getAddress(got)===getAddress(value),`Tax binding mismatch: ${name}`);
    }
    check(await publicClient.getBalance({address:contract.address})>=TAX_SAMPLE,'Tax sample reserve is missing');
    previous.status='complete';previous.verifiedAt=new Date().toISOString();previous.runtimeHash=runtimeHash;
    previous.blockNumber=receipt.blockNumber.toString();previous.gasUsed=receipt.gasUsed.toString();
    previous.effectiveGasPrice=receipt.effectiveGasPrice.toString();
    previous.gasCostWei=(receipt.gasUsed*receipt.effectiveGasPrice).toString();
    await writeJson(file,previous);console.log(`TaxSimulator verified: ${contract.address}`);
  };
  if(previous||verifyOnly)return verify();
  check(pending===await publicClient.getTransactionCount({address:owner,blockTag:'latest'}),'Signer has pending transactions');
  check(!(await publicClient.getCode({address:contract.address})),'Predicted tax address is occupied');
  const price=await publicClient.getGasPrice();check(price<=GAS_PRICE_CAP,'Gas price exceeds cap');
  const estimated=await publicClient.estimateGas({account:owner,data,value:TAX_SAMPLE,gasPrice:GAS_PRICE_CAP});
  const gas=(estimated*120n+99n)/100n, maximumCost=gas*GAS_PRICE_CAP+TAX_SAMPLE;
  check(maximumCost<=TOTAL_COST_CAP,'Tax deployment exceeds total cap');
  check(await publicClient.getBalance({address:owner})>=maximumCost,'Insufficient deployment balance');
  const preview={chainId:4663,owner,address:contract.address,nonce:nonce.toString(),executor,quoter,nativeSampleAmount:TAX_SAMPLE.toString(),
    sourceHash:artifact.sourceHash,creationHash:keccak256(data),runtimeHash,gasLimit:gas.toString(),gasPriceCapWei:GAS_PRICE_CAP.toString(),maximumCostWei:maximumCost.toString()};
  const previewHash=keccak256(toHex(JSON.stringify(preview)));
  await writeJson(path.resolve(ROOT,'../../../.tmp/tax-helper-deployment-preview.json'),{...preview,previewHash,estimatedGas:estimated.toString()});
  console.log(JSON.stringify({mode:execute?'execute':'preview',...preview,previewHash,estimatedGas:estimated.toString(),estimatedGasCostEth:formatEther(estimated*price),maximumCostEth:formatEther(maximumCost)},null,2));
  if(!execute)return;
  check(requestedHash===previewHash,'Tax preview changed; review current preview');
  check(/^0x[0-9a-fA-F]{64}$/.test(process.env.PRIVATE_KEY??''),'PRIVATE_KEY missing or invalid');
  let account;try{account=privateKeyToAccount(process.env.PRIVATE_KEY);}catch{throw Error('PRIVATE_KEY invalid');}
  check(account.address===owner,'Signer differs from deployment owner');
  const gasPrice=(await publicClient.getGasPrice())*120n/100n;check(gasPrice<=GAS_PRICE_CAP,'Gas price exceeds cap');
  check(await publicClient.getTransactionCount({address:owner,blockTag:'pending'})===Number(nonce),'Signer nonce changed');
  const serialized=await account.signTransaction({chainId:4663,type:'legacy',nonce:Number(nonce),gas,gasPrice,value:TAX_SAMPLE,data});
  const transactionHash=keccak256(serialized);
  const manifest={...preview,status:'signed',revision:`robinhood-tax-${artifact.sourceHash.slice(0,12)}-${contract.address.slice(-8)}`,transactionHash,constructorArgs:args};
  await writeJson(file,manifest);
  const wallet=createWalletClient({account,chain,transport:http(RPC,{timeout:60000,retryCount:0})});
  const sent=await wallet.sendRawTransaction({serializedTransaction:serialized});check(sent===transactionHash,'Broadcast hash mismatch');
  manifest.status='broadcast';await writeJson(file,manifest);
  await publicClient.waitForTransactionReceipt({hash:sent,confirmations:1,timeout:120000});
  return deployTaxSimulator({execute:false,verifyOnly:true,publicClient,chain,RPC,GAS_PRICE_CAP,TOTAL_COST_CAP,readJson,writeJson,check});
}
