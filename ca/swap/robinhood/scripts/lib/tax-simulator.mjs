import fs from 'node:fs/promises';
import path from 'node:path';
import { bytesToHex, createAddressFromString, hexToBytes } from '@ethereumjs/util';
import { getAddress, keccak256 } from 'viem';
import { ROOT, compilerInput, compilerInputHash } from '../compile.mjs';
import { localVM } from '../../test/vm.mjs';
import { CURRENT_DEPLOYMENT_FILE } from './deployment-files.mjs';

export { TAX_MANIFEST } from './deployment-files.mjs';
export const TAX_SAMPLE = 1_000_000_000_000_000n;
export const readTaxJson = file => fs.readFile(file, 'utf8').then(JSON.parse).catch(error => { if(error.code==='ENOENT')return null;throw error; });
export async function taxSimulatorCandidate(publicClient, nonce, { owner: requestedOwner } = {}) {
  const base = await readTaxJson(path.join(ROOT, CURRENT_DEPLOYMENT_FILE));
  if(base?.status!=='complete'||base.chainId!==4663||await publicClient.getChainId()!==4663)throw Error('Invalid Robinhood core deployment');
  const artifact=await readTaxJson(path.join(ROOT,'artifacts/TaxSimulator.json'));
  if(artifact?.sourceHash!==compilerInputHash(await compilerInput()))throw Error('Generate current tax ABI/artifact first');
  const owner=getAddress(requestedOwner ?? base.auxiliaryDeployer ?? base.owner), executor=base.contracts.SwapExecutor, quoter=base.contracts.FixedRouteQuoter;
  const v=await localVM({TaxSimulator:artifact},{sender:owner,nonce});
  for(const name of ['SwapExecutor','FixedRouteQuoter']){
    const code=await publicClient.getCode({address:base.contracts[name]});
    if(!code||keccak256(code)!==base.deployments[name].runtimeHash)throw Error(`Core runtime mismatch: ${name}`);
    await v.vm.stateManager.putCode(createAddressFromString(base.contracts[name]),hexToBytes(code));
  }
  const args=[owner,executor,quoter], contract=await v.deploy('TaxSimulator',args);
  const runtime=bytesToHex(await v.vm.stateManager.getCode(createAddressFromString(contract.address)));
  return {base,artifact,args,contract,runtime,owner,executor,quoter};
}
