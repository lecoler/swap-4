import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compile, compilerInput, compilerInputHash } from '../robinhood/scripts/compile.mjs';

export const ADAPTER_ARTIFACTS = ['UniswapV2Adapter','PancakeV2Adapter','PotatoV2Adapter','UniswapV3Adapter',
  'PancakeV3Adapter','AlgebraV1Adapter','UniswapV4Adapter','PancakeInfinityAdapter','MetricAdapter',
  'PonsV2CurveAdapter','FlapCurveAdapter','FourMemeCurveAdapter','OpenFourCurveAdapter','CheeseCurveAdapter','GeniusCurveAdapter'];
const root=fileURLToPath(new URL('../',import.meta.url));
const fixtures=['robinhood/test/Mocks.sol','robinhood/test/CurveMocks.sol','bsc/test/MetricMocks.sol',
  'shared/test/AdapterFailureMocks.sol','bsc/test/LiveRoundtrip.sol'];
export async function compileAdapterFailures({tests=false,cache}={}){
  const selected=[...ADAPTER_ARTIFACTS,'SwapExecutor','FixedRouteQuoter','LayeredPathQuoter','LegProbeQuoter'];
  const options={root,directories:['robinhood','shared','bsc','xlayer'].map(d=>path.join(root,d)),tests,
    transformInput(input){
      for(const file of Object.keys(input.sources))if(file.includes('/test/')&&!fixtures.includes(file))delete input.sources[file];
      input.settings.outputSelection={'*':Object.fromEntries(selected.map(n=>[n,['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']]))};
      if(tests)for(const file of fixtures)input.settings.outputSelection[file]={'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']};
      return input;
    }};
  const sourceHash=compilerInputHash(await compilerInput(options));
  if(cache){
    try{const saved=JSON.parse(await fs.readFile(cache,'utf8'));if(saved.artifacts.UniswapV2Adapter.sourceHash===sourceHash)return saved;}
    catch(e){if(e.code!=='ENOENT')throw e;}
  }
  const result=await compile(options);
  if(cache){await fs.mkdir(path.dirname(cache),{recursive:true});await fs.writeFile(cache,JSON.stringify(result));}
  return result;
}
