import { compileBsc } from './compile.mjs';
// Select only the fixtures required by this adapter; unrelated protocol test
// harnesses have their own compiler roots and must not enter this build.
export const compileMetric = () => compileBsc({tests:true,transformInput(input){
 for(const file of Object.keys(input.sources))if(file.includes('/test/')&&!['bsc/test/MetricMocks.sol','robinhood/test/Mocks.sol','bsc/test/LiveRoundtrip.sol'].includes(file))delete input.sources[file];
 input.settings.outputSelection={'shared/adapters/MetricAdapter.sol':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']},
 'bsc/test/MetricMocks.sol':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']},
 'bsc/test/LiveRoundtrip.sol':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']},
 'robinhood/test/Mocks.sol':{'MockToken':['abi','evm.bytecode.object','evm.deployedBytecode.object'],'MockWrapped':['abi','evm.bytecode.object','evm.deployedBytecode.object']},
 'robinhood/SwapExecutor.sol':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']},
 'robinhood/FixedRouteQuoter.sol':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences','storageLayout']},'*':{'':['ast']}};
 return input;
}});
