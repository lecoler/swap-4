import type {CandidateQuoteGroup} from '../../src/ecosystems/evm/domains/swap-aggregator/layered-types';

// Only worker results enter this registry. Never trust a serialized/client key.
// Frozen DAGs and legs make reference reuse safe; splitting creates a new DAG.
const prepared=new WeakMap<CandidateQuoteGroup['group'],{legs:CandidateQuoteGroup['legs'];key:string}>();
export function rememberGroupKeys(groups:readonly CandidateQuoteGroup[],keys:readonly string[]){
  if(groups.length!==keys.length)throw Error('COMPUTE_HASH_COUNT');
  groups.forEach((value,i)=>{
    for(const leg of value.legs)Object.freeze(leg);Object.freeze(value.legs);
    for(const node of value.group.nodes){Object.freeze(node.next);Object.freeze(node);}Object.freeze(value.group.nodes);
    Object.freeze(value.group.roots);Object.freeze(value.group.currencies);Object.freeze(value.group);
    prepared.set(value.group,{legs:value.legs,key:keys[i]});
  });
}
export function preparedGroupKey(value:CandidateQuoteGroup){
  const row=prepared.get(value.group);return row?.legs===value.legs?row.key:undefined;
}
