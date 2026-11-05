import { decodeErrorResult, toFunctionSelector, type Hex } from 'viem';
import { formatAbiItem } from 'viem/utils';
import { ERC6093_ERROR_ABI, STANDARD_ERROR_ABI, TOKEN_CUSTOM_ERROR_ABI } from '../../src/ecosystems/evm/domains/trading/contract-error-catalog';
import { LAYERED_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/LayeredPathQuoter';
import { FAST_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/FastPathQuoter';
import { FIXED_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/FixedRouteQuoter';
import { PATH_QUOTER_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/PathQuoter';
import { EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';

let names:Map<string,string>|undefined;
function knownName(selector:string){
  if(!names){
    names=new Map();
    for(const item of [...STANDARD_ERROR_ABI,...TOKEN_CUSTOM_ERROR_ABI,...ERC6093_ERROR_ABI,...LAYERED_QUOTER_ABI,
      ...FAST_QUOTER_ABI,...FIXED_QUOTER_ABI,...PATH_QUOTER_ABI,...EXECUTOR_ABI]){
      if(item.type==='error')names.set(toFunctionSelector(formatAbiItem(item)),item.name);
    }
  }
  return names.get(selector);
}
// Never emit free-form provider/token text or the arguments of custom errors.
const standardReasons=new Map([
  ['ERC20: transfer amount exceeds balance','INSUFFICIENT_BALANCE'],
  ['ERC20: insufficient allowance','INSUFFICIENT_ALLOWANCE'],
  ['Pancake: TRANSFER_FAILED','TRANSFER_FAILED'],
  ['TransferHelper: TRANSFER_FROM_FAILED','TRANSFER_FROM_FAILED'],
  ['STF','TRANSFER_FROM_FAILED'],
]);

export function revertDiagnostics(data?:Hex){
  if(!data)return {revertReason:'NO_SELECTOR'};
  const revertSelector=data.slice(0,10).toLowerCase();
  const name=knownName(revertSelector);
  let revertReason=name??'UNKNOWN_SELECTOR';
  if((name==='Panic'||name==='Error')&&data.length<=2058){
    try{
      const decoded=decodeErrorResult({abi:STANDARD_ERROR_ABI,data});
      if(decoded.errorName==='Panic'&&decoded.args[0]<=255n)revertReason='PANIC_0x'+decoded.args[0].toString(16);
      if(decoded.errorName==='Error')revertReason=standardReasons.get(decoded.args[0])??'UNRECOGNIZED_ERROR_STRING';
    }catch{revertReason='MALFORMED_STANDARD_ERROR';}
  }
  return {revertSelector,revertReason};
}
